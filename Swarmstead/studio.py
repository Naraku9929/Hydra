"""File-based replay with an optional loopback editor for the active Pi session."""
import os,re,sys,json,time,threading,html,webbrowser,shutil
from pathlib import Path
BASE=Path(__file__).resolve().parent
DOC=BASE/'UE59-Documentation.html'
def docs(path):
    s=path.read_text(encoding='utf8')
    result={}
    for slug,name,part in re.findall(r'<details id="([^"]+)"[^>]*><summary>(.*?)</summary>.*?<section>(.*?)</section>',s,re.S):
        result[slug]=(html.unescape(name),' '.join(html.unescape(re.sub('<[^>]*>',' ',part)).split()))
    if len(result)!=30:raise ValueError("Incomplete UE 5.9 documentation snapshot")
    return result
def excerpts(group,pages):
    fragments=[];where=[]
    for q in group["questions"]:
        title,text=pages[q["doc"]]
        at=text.lower().index(q["anchor"].lower())
        lo=max(0,at-162); hi=min(len(text),at+244)
        fragments.append(title+"\n"+text[lo:hi])
        if title not in where:where.append(title)
    return "\n".join(fragments),where


class Feed:
    """Publish a bounded tail and immutable completed chunks via local script tags."""
    CHUNK = 32

    def __init__(self, out, quiet, announce=True):
        self.out = Path(out)
        self.out.mkdir(parents=True, exist_ok=True)
        self.path = self.out / "Live.html"
        self.start = time.monotonic()
        self.lock = threading.Lock()
        self.tail = []
        self.base = 0
        self.closed = False
        self.path.write_bytes((BASE / "studio.html").read_bytes())
        for name in ("Pixelify.ttf", "OFL.txt", "office.js", "cast.js", "tiles.js", "feed-reader.js", "routing.js", "pinboard.js",
                     "portraits.png", "actors.png", "backs.png", "workshop.jpg", "board.css"):
            shutil.copyfile(BASE / name, self.out / name)
        self.emit("stage", msg="Checking local sources")
        if announce:
            print("Live feed:", self.path, flush=True)
        if not quiet:
            webbrowser.open(self.path.as_uri())

    def publish(self):
        data = json.dumps(self.tail, ensure_ascii=True, separators=(",", ":"), allow_nan=False)
        return "window.receive(" + str(self.base) + "," + data.replace("<", r"\u003c") + ");"

    def atomic(self, name, body):
        temp = self.out / "feed.tmp"
        temp.write_text(body, encoding="ascii")
        for n in range(40):
            try:
                temp.replace(self.out / name)
                return
            except PermissionError:
                if n == 39:
                    raise
                time.sleep(.015)

    def emit(self, kind, **kw):
        with self.lock:
            if self.closed:
                return
            if len(self.tail) == self.CHUNK:
                self.atomic(f"feed-{self.base}.js", self.publish())
                self.base += self.CHUNK
                self.tail.clear()
            self.tail.append(dict(kind=kind, t=round(time.monotonic()-self.start, 3), **kw))
            self.atomic("feed.js", self.publish())
            self.closed = kind in ("done", "error")


def read_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError, RecursionError):
        return None


def clean(value, limit=600):
    text = " ".join(str(value or "").split())[:limit]
    return re.sub(r"(?i)(bearer\s+|(?:api[_-]?key|token|password)\s*[:=]\s*)\S+",
                  r"\1[redacted]", text)


def members(data):
    if isinstance(data, dict):
        data = data.get("members", data.get("agents", data))
    if isinstance(data, dict):
        data = [dict(item, id=item.get("id") or key) for key, item in data.items()
                if isinstance(item, dict)]
    found = {}
    for m in data if isinstance(data, list) else []:
        if not isinstance(m, dict) or m.get("role") == "monitor":
            continue
        mid = clean(m.get("id") or m.get("name"), 80)
        if mid and mid not in found:
            found[mid] = dict(m, id=mid, role=clean(m.get("role"), 50) or "worker")
    return list(found.values())


class Tail:
    """Consume complete lines independently, including rotated and truncated files."""
    def __init__(self):
        self.offsets = {}

    def rows(self, path, final=False):
        try:
            with path.open("rb") as stream:
                stat = os.fstat(stream.fileno())
                inode, at = self.offsets.get(path, (None, 0))
                if inode != stat.st_ino or stat.st_size < at:
                    at = 0
                stream.seek(at)
                for line in stream:
                    if not final and not line.endswith(b"\n"):
                        break
                    self.offsets[path] = (stat.st_ino, stream.tell())
                    try:
                        row = json.loads(line)
                    except (ValueError, RecursionError):
                        continue
                    if isinstance(row, dict):
                        yield row
        except OSError:
            return


STATES = {"working": ("Working", "*", "hot"), "tool": ("Using a tool", ">", "hot"),
          "held": ("Paused by watchdog", "!", ""), "queued": ("Queued for slot", "...", ""),
          "waiting": ("Waiting", "...", "posted"), "killed": ("Stopped", "!", ""),
          "stopped": ("Stopped", "-", ""), "starting": ("Starting", ".", "")}


class Mirror:
    def __init__(self, run, feed, plan, team):
        self.run, self.feed, self.tail = run, feed, Tail()
        self.ids = {m["id"]: i for i, m in enumerate(team)}
        self.team, self.states, self.spent = team, {}, {}
        self.posts = []
        self.checklist = None
        self.git_progress = plan.get("gitProgress") is True
        self.goal = clean(plan.get("goal") or plan.get("task") or "Swarm task", 2000)
        roles = [m["role"].title() if m["id"] == m["role"] else
                 f"{m['id']} ({m['role']})" for m in team]
        tasks = [dict(q=self.goal, choices=[])]
        tasks.extend(dict(q=m["id"] + ": " + clean(m.get("brief")), choices=[])
                     for m in team if m.get("brief"))
        feed.emit("crew", roles=roles, members=[dict(id=m["id"], role=m["role"]) for m in team])
        feed.emit("plan", n=1, total=1)
        feed.emit("round", title="Pi swarm", mode="swarm", questions=tasks, sources=[], roles=roles)

        if str(plan.get("id", "")).startswith("tasks-"):
            from Swarmstead.checklist import Checklist
            self.checklist = Checklist(team, feed, clean, plan.get("goal", ""))

    def board(self, final):
        for row in self.tail.rows(self.run / "board.jsonl", final):
            text = clean(row.get("text") or row.get("message"), 800)
            who = clean(row.get("from") or row.get("author") or "system")
            kind = clean(row.get("kind") or "message")
            self.posts.append(f"{who} [{kind}] {text}")
            if who == "user" and self.checklist:
                pin = re.match(r"^Post-it (T\d{2}) - (.+)$",text)
                if pin and pin[1] in self.checklist.rows:
                    self.feed.emit("sticky",key=pin[1],author="You",text=pin[2])
                    continue
            if who not in self.ids:
                self.feed.emit("stage", msg=self.posts[-1])
                continue
            i = self.ids[who]
            dest = row.get("to") or []
            refs = dest if isinstance(dest, list) else [dest]
            targets = [clean(x).lstrip("@") for x in refs] + re.findall(r"@([\w-]+)", text)
            to = [self.ids[x] for x in dict.fromkeys(targets) if x in self.ids and x != who]
            if self.checklist:
                self.checklist.post(i, kind, text, git_progress=self.git_progress)
            decision = kind == "result" and self.team[i]["role"] == "verifier"
            self.feed.emit("decision" if decision else "post", i=i, answer=text, tokens=0,
                           boardKind=kind, to=to or ["board"])

    def sessions(self, final):
        base = self.run / "sessions"
        for f in (*base.glob("*.jsonl"), *base.glob("*/*.jsonl")):
            if not f.resolve().is_relative_to(self.run.resolve()):
                continue
            owner = f.stem if f.parent == base else f.parent.name
            owner = owner if owner in self.ids else re.sub(r"-\d+$", "", owner)
            for row in self.tail.rows(f, final):
                msg = row.get("message", row)
                if not isinstance(msg, dict) or msg.get("role") != "assistant":
                    continue
                i = self.ids.get(clean(row.get("member") or owner))
                if i is None:
                    continue
                content = msg.get("content")
                for part in content if isinstance(content, list) else [content]:
                    if isinstance(part, str):
                        part = {"type": "text", "text": part}
                    if not isinstance(part, dict):
                        continue
                    tool = part.get("type") in ("toolCall", "tool_call")
                    # Tool arguments can contain shell secrets. Never export them.
                    text = clean(part.get("name") if tool else part.get("text") if part.get("type") == "text" else "", 400)
                    if text:
                        self.feed.emit("member", i=i, state="Using a tool" if tool else "Working",
                                       mark=">" if tool else "*", cls="hot", msg=text)

    def scan(self, final=False):
        self.sessions(final)
        self.board(final)
        if self.git_progress and self.checklist:
            self.checklist.reconcile(read_json(self.run / "progress.json"))
        for m in members(read_json(self.run / "members.json")):
            i = self.ids.get(m["id"])
            if i is None:
                continue
            state = clean(m.get("state") or m.get("status") or "unknown", 50)
            if state not in ("killed", "stopped"):
                if m.get("held"):
                    state = "held"
                elif m.get("queued"):
                    state = "queued"
            if self.checklist and state in ("tool", "working"):
                self.checklist.active(i)
            usage = m.get("usage")
            try:
                spent = int(usage.get("output", usage.get("outputTokens"))) if isinstance(usage, dict) else None
            except (ValueError, TypeError, OverflowError):
                spent = None
            delta = 0
            if spent is not None and 0 <= spent < 2**53:
                delta = max(0, spent - self.spent.get(i, 0))
                self.spent[i] = spent
            changed = state != self.states.get(i)
            if changed or delta:
                self.states[i] = state
                label, mark, cls = STATES.get(state, (state.title(), ".", ""))
                self.feed.emit("member", i=i, state=label, mark=mark, cls=cls,
                               tokens=delta, msg=label if changed else "")

    def finish(self, results):
        self.scan(final=True)
        page = '<!doctype html><meta charset="utf-8"><title>Swarm results</title><style>body{max-width:900px;margin:auto;font:16px/1.5 Segoe UI}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>'
        page += "<h1>Swarm results</h1><p>" + html.escape(self.goal) + "</p><pre>"
        page += html.escape("\n\n".join(self.posts)) + "</pre><h2>Results</h2><pre>"
        page += html.escape(json.dumps(results, indent=2, ensure_ascii=False)) + "</pre>"
        from Swarmstead.checklist import completed
        ok = completed(results)
        reason = ""
        if self.checklist:
            self.checklist.finish(results, ok)
            reason = self.checklist.reason
        if not ok and isinstance(results, dict):
            early = results.get("earlyFinish")
            stopped = results.get("cannotGoOn")
            if isinstance(early, dict):
                reason = "Early finish. " + clean(early.get("unmet") or early.get("blocker"))
            elif isinstance(stopped, dict):
                reason = "Blocked. " + clean(stopped.get("reason") or stopped.get("missing"))
            else:
                reason = "Run stopped. " + clean(results.get("summary") or results.get("outcome"))
        review = ok and bool(reason)
        title = "Stopped" if not ok else "Review needed" if review else "Complete"
        page = page.replace("<h1>Swarm results</h1>", "<h1>" + title + "</h1><p>" +
                            html.escape(reason) + "</p>", 1)
        (self.feed.out / "results.html").write_text(page, encoding="utf8")
        self.feed.emit("done" if ok else "error", href="results.html", review=review,
                       msg=reason or ("Run complete" if ok else "Outcome unconfirmed"))


def watch_pi(cwd, runs=None, quiet=False, *, slots=None, context=None, board_root=None, activity=None, inbox=None):
    """One owner thread serializes final drains and shutdown. Never edit a Pi run."""
    from datetime import datetime
    swarms = Path(cwd) / ".pi/swarms"
    runs = Path(runs or BASE / "runs")
    known = set(swarms.glob("*"))
    active = {}
    editors = []
    stop = threading.Event()

    def scan(closing):
        for run in swarms.glob("*"):
            if run in known or not run.is_dir() or not run.resolve().is_relative_to(swarms.resolve()):
                continue
            plan = read_json(run / "plan.json")
            plan = plan if isinstance(plan, dict) else {}
            team = members(plan.get("members") or plan.get("agents")) or members(read_json(run / "members.json"))
            if not team:
                continue
            out = runs / (datetime.now().strftime("%Y%m%d-%H%M%S-%f-pi-") + run.name[:64])
            active[run] = Mirror(run, Feed(out, True, announce=False), plan, team)
            if slots:
                active[run].feed.emit("capacity", config=slots, context=context)
            known.add(run)
            mirror=active[run]
            if inbox and board_root:
                from Swarmstead.board import Board
                try:
                    editor=Board(board_root,mirror.feed,mirror,inbox)
                    editors.append(editor)
                    editor.start(quiet)
                    continue
                except OSError as exc:
                    print("Board editor unavailable:",exc,file=sys.stderr)
            if not quiet:
                webbrowser.open(mirror.feed.path.as_uri())
        busy = activity() if active and activity and not closing else None
        for run, mirror in list(active.items()):
            if activity and not closing and busy != getattr(mirror, "last_busy", False):
                mirror.feed.emit("occupancy", busy=busy)
                mirror.last_busy = busy
            if board_root:
                from Swarmstead.control import notes
                try:
                    pins = notes(board_root)["pins"]
                except (OSError, ValueError):
                    pins = None
                if pins != getattr(mirror, "last_pins", False):
                    mirror.feed.emit("pinboard", pins=pins)
                    mirror.last_pins = pins
            results = read_json(run / "results.json")
            if isinstance(results, (dict, list)):
                mirror.finish(results)
            elif closing or not run.is_dir():
                mirror.scan(final=True)
                if mirror.checklist:
                    mirror.checklist.finish({}, False)
                mirror.feed.emit("error", msg="Pi closed before results were available")
            else:
                mirror.scan()
                continue
            del active[run]

    def loop():
        while True:
            closing = stop.is_set()
            try:
                scan(closing)
            except (OSError, ValueError, RuntimeError) as exc:
                print("Swarmstead read retry:", exc, file=sys.stderr)
            if closing:
                return
            stop.wait(.4)

    thread = threading.Thread(target=loop, daemon=True, name="Swarmstead")
    thread.start()

    def close():
        stop.set()
        thread.join(5)
        for editor in editors:
            editor.close()

    return close
