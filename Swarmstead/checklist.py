"""Reflect board evidence for the complete approved checklist, without editing Pi files."""
import re

SHA = r"(?:[a-f0-9]{64}|[a-f0-9]{40})\b"
STATUS = re.compile(r"^(?:@[\w-]+[,:]?\s+)*(START|LANDED|BLOCKED|PASS)\b", re.I)
ITEM = re.compile(r"^(T\d{2})\.\s+(.+)$", re.M)


def completed(results):
    return (isinstance(results, dict)
            and results.get("outcome", results.get("status")) in ("done", "completed", "success")
            and not results.get("earlyFinish") and not results.get("cannotGoOn"))


class Checklist:
    def __init__(self, team, feed, clean, goal=""):
        self.feed = feed
        self.rows = {}
        self.passed = None
        self.verifiers = set()
        self.reason = ""
        self.verified = False
        self.landings = {}
        for i, member in enumerate(team):
            if member["role"] == "verifier":
                self.verifiers.add(i)
            if member["role"] != "worker":
                continue
            for key, title in ITEM.findall(str(member.get("brief", ""))):
                if key in self.rows:
                    self.rows[key].update(state="Conflict", owner=None, detail="Duplicate task ID")
                else:
                    self.rows[key] = dict(key=key, title=clean(title, 6000), owner=i,
                                          state="Queued", detail="")
        # A brief edited out of the plan must not silently reduce the total.
        for key, title in ITEM.findall(str(goal)):
            self.rows.setdefault(key, dict(key=key, title=clean(title, 6000), owner=None,
                                           state="Conflict", detail="Missing task owner"))
        feed.emit("checklist", items=[dict(self.rows[k]) for k in sorted(self.rows)])

    def change(self, row, state, detail=""):
        if row["state"] != state or row["detail"] != detail:
            row.update(state=state, detail=detail)
            self.feed.emit("progress", key=row["key"], state=state, detail=detail)

    def active(self, i):
        pending = [r for r in self.rows.values() if r["owner"] == i and r["state"] != "Landed"]
        if len(pending) == 1 and pending[0]["state"] == "Queued":
            self.change(pending[0], "Working")

    def reconcile(self, progress):
        """Only controller-checked task receipts count for a guarded Git run."""
        if not isinstance(progress, dict) or not isinstance(progress.get("confirmed"), dict):
            return
        head = str(progress.get("head", ""))
        if not re.fullmatch(SHA, head):
            return
        self.passed = head if progress.get("passed") is True else None
        for key, row in self.rows.items():
            sha = str(progress["confirmed"].get(key, ""))
            if row["owner"] is None:
                continue
            if re.fullmatch(SHA, sha):
                self.landings[key] = sha
                self.change(row, "Landed", sha[:10])
            elif self.landings.pop(key, None) and row["state"] == "Landed":
                self.change(row, "Unconfirmed", "Awaiting Git confirmation")

    def post(self, i, kind, text, *, git_progress=False):
        match = STATUS.match(text)
        if not match:
            return
        verb = match[1].upper()
        if git_progress and verb in ("PASS", "LANDED"):
            return
        rest = text[match.end():].lstrip(" :,-")
        sha = re.match(SHA, rest.removeprefix("#"), re.I)
        verifier = i in self.verifiers
        if verifier:
            if verb == "PASS" and kind == "result":
                self.passed = sha[0].lower() if sha else None
            if verb != "BLOCKED":
                return
        owned = [r for r in self.rows.values() if r["owner"] is not None and (verifier or r["owner"] == i)]
        ids = set(re.findall(r"\bT\d{2}\b", rest.upper()))
        targets = [r for r in owned if r["key"] in ids]
        if verb == "BLOCKED":
            if verifier or owned:
                self.passed = None
            if not targets:
                targets = owned
                if git_progress and len(owned) > 1:
                    targets = [r for r in owned if r["key"] not in self.landings][:1]
        elif not ids and len(owned) == 1:
            targets = owned
        for row in targets:
            key = row["key"]
            if verb == "BLOCKED":
                last = self.landings.get(key, "")
                evidence = ("Last landing " + last[:10] + " · ") if last else ""
                self.change(row, "Blocked", evidence + (rest[:350] or "Needs clarification"))
            elif verb == "START":
                self.passed = None
                self.change(row, "Working")
            elif verb == "LANDED" and sha:
                self.passed = None
                self.landings[key] = sha[0].lower()
                self.change(row, "Landed", sha[0][:10])

    def finish(self, results, ok):
        branch = results.get("branch") if isinstance(results, dict) else None
        tip = branch.get("commit") if isinstance(branch, dict) else None
        ok = ok and completed(results)
        missing = [key for key, row in self.rows.items()
                   if row["owner"] is None or row["state"] != "Landed" or key not in self.landings]
        if not ok:
            self.reason = "Run stopped or ended early"
        elif not self.rows:
            self.reason = "No numbered tasks found in the plan"
        elif missing:
            self.reason = "Missing or disputed landings for " + ", ".join(missing)
        elif not self.passed or self.passed != str(tip).lower():
            self.reason = "No current verifier PASS for the final team commit"
        else:
            self.verified = True
        for row in self.rows.values():
            if self.verified:
                self.change(row, "Verified", self.passed[:10])
            elif row["state"] in ("Queued", "Working"):
                self.change(row, "Unconfirmed" if ok else "Stopped")
