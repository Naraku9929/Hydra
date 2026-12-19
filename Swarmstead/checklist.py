"""Show the approved plan and board evidence without changing Pi's files."""
import re

SHA = r"(?:[a-f0-9]{64}|[a-f0-9]{40})\b"
STATUS = re.compile(r"^(?:@[\w-]+[,:]?\s+)*(START|LANDED|BLOCKED|PASS)\b", re.I)


class Checklist:
    def __init__(self, team, feed, clean):
        self.feed = feed
        self.rows = {}
        self.passed = None
        self.verifiers = set()
        for i, member in enumerate(team):
            if member["role"] == "verifier":
                self.verifiers.add(i)
            if member["role"] != "worker":
                continue
            for line in str(member.get("brief", "")).splitlines():
                match = re.match(r"^(T\d{2})\.\s+(.+)", line.strip())
                if match:
                    key, title = match.groups()
                    if key in self.rows:
                        self.rows[key].update(state="Conflict", owner=None)
                    else:
                        self.rows[key] = dict(key=key, title=clean(title, 6000), owner=i,
                                              state="Queued", detail="")
        if self.rows:
            feed.emit("checklist", items=[dict(self.rows[k]) for k in sorted(self.rows)])

    def change(self, row, state, detail=""):
        if row["state"] != state or row["detail"] != detail:
            row.update(state=state, detail=detail)
            self.feed.emit("progress", key=row["key"], state=state, detail=detail)

    def active(self, i):
        # Only infer a specific task when this worker has exactly one pending item.
        pending = [r for r in self.rows.values() if r["owner"] == i and r["state"] != "Landed"]
        if len(pending) == 1 and pending[0]["state"] == "Queued":
            self.change(pending[0], "Working")

    def post(self, i, kind, text):
        match = STATUS.match(text)
        if not match:
            return
        verb = match[1].upper()
        rest = text[match.end():].lstrip(" :,-")
        sha = re.match(SHA, rest, re.I)
        if i in self.verifiers:
            if kind == "result" and verb == "PASS" and sha:
                self.passed = sha[0].lower()
            if verb != "BLOCKED":
                return
        owned = [r for r in self.rows.values() if r["owner"] == i or i in self.verifiers]
        ids = set(re.findall(r"\bT\d{2}\b", rest.upper()))
        for row in owned:
            if row["key"] not in ids and (ids or len(owned) != 1):
                continue
            if verb == "BLOCKED":
                self.passed = None
                self.change(row, "Blocked", rest[:350])
            elif verb == "START":
                self.passed = None
                self.change(row, "Working")
            elif verb == "LANDED" and sha:
                self.passed = None
                self.change(row, "Landed", sha[0][:10])

    def finish(self, results, ok):
        branch = results.get("branch") if isinstance(results, dict) else None
        tip = branch.get("commit") if isinstance(branch, dict) else None
        verified = ok and self.passed and self.passed == str(tip).lower()
        for row in self.rows.values():
            if verified and row["state"] == "Landed":
                self.change(row, "Verified", self.passed[:10])
            elif row["state"] in ("Queued", "Working"):
                self.change(row, "Unconfirmed" if ok else "Stopped")
