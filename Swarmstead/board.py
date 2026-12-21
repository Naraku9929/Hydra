"""Local task board. Only the launcher can enable editing. Saved Live.html stays portable."""

import hashlib
import json
import re
import secrets
import tempfile
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from Swarmstead import control, tasks

LOCK = threading.RLock()
BASE = Path(__file__).resolve().parent
ASSETS = {
    "Live.html",
    "Pixelify.ttf",
    "portraits.png",
    "actors.png",
    "backs.png",
    "workshop.jpg",
    "cast.js",
    "office.js",
    "tiles.js",
    "routing.js",
    "pinboard.js",
    "feed-reader.js",
    "results.html",
    "UE59-Documentation.html",
    "board.css",
}
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ttf": "font/ttf",
    ".css": "text/css",
}


def draft(data):
    source = data.decode("utf-8-sig")
    items = tasks.parse(source, allow_done=True)[1]
    rows = []
    if items:
        plan = tasks.make_plan(source)
        for member in plan["members"]:
            for key, title in re.findall(r"^(T\d{2})\. (.+)$", member["brief"], re.M):
                rows.append(dict(key=key, title=title, owner=member["id"]))
    return sorted(rows, key=lambda r: r["key"])


def update_file(root, saved, text, key=None):
    """Preserve Markdown, checked items, comments, BOM and newline convention."""
    source = saved.decode("utf8")
    nl = "\r\n" if "\r\n" in source else "\n"
    ends = []
    previous = tasks.parse(source, ends=ends, allow_done=True)[1]
    if "<!--" in text or "[post-it]" in text.lower():
        raise ValueError("Please remove the reserved comment or Post-it marker.")
    expected = previous.copy()
    if key:
        if not re.fullmatch(r"T\d\d", key) or not 1 <= int(key[1:]) <= len(previous):
            raise ValueError("Task changed. Refresh the board.")
        index = int(key[1:]) - 1
        if re.search(r"\[files?:", text, re.I):
            raise ValueError("Declare files on the task itself.")
        note = " [Post-it] " + text
        expected[index] += note
        lines = source.splitlines(keepends=True)
        at = ends[index] - 1 if ends else len(lines) - 1
        lines[at] = lines[at].rstrip("\r\n") + note + nl
        source = "".join(lines)
    else:
        if previous and not ends:
            # Preserve a plain one-off instruction as the first item when starting a list.
            match = re.match(r"(?s)^\ufeff?(?:\s*<!--.*?-->\s*)*", source)
            if "<!--" in source[match.end() :]:
                raise ValueError("Convert the plain prompt to a checklist before appending a task.")
            source = source[: match.end()] + nl + "- [ ] " + previous[0] + nl
        expected.append(text)
        source += ("" if source.endswith("\n") else nl) + "- [ ] " + text + nl
    if tasks.parse(source)[1] != expected:
        raise ValueError("Use a plain description without a leading checkbox or Markdown list.")
    data = source.encode("utf8")
    rows = draft(data)
    with tempfile.NamedTemporaryFile(dir=root, delete=False) as stream:
        temp = Path(stream.name)
        stream.write(data)
    try:
        if tasks.read_tasks(root) != saved:
            raise ValueError("Tasks.md changed. Refresh the board before saving.")
        temp.replace(root / "Tasks.md")
    finally:
        temp.unlink(missing_ok=True)
    return rows


class Board:
    def __init__(self, root, feed, mirror=None, inbox=None):
        self.root, self.feed, self.mirror, self.inbox = root, feed, mirror, inbox
        self.future = []
        self.prefix = "/" + secrets.token_urlsafe(24) + "/"
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.board = self
        self.host = "127.0.0.1:" + str(self.server.server_port)
        self.url = "http://" + self.host + self.prefix + "Live.html"
        self.thread = threading.Thread(target=self.server.serve_forever, args=(0.1,), daemon=True)

    def start(self, quiet=False):
        self.thread.start()
        if not quiet:
            print("Task pinboard:", self.url, flush=True)
            webbrowser.open(self.url)

    def close(self):
        if self.thread.is_alive():
            self.server.shutdown()
            self.thread.join(2)
        self.server.server_close()

    def state(self):
        saved = tasks.read_tasks(self.root)
        rows = draft(saved)
        if self.mirror:
            rows = [r for r in rows if (r["key"], r["title"]) in self.future]
        return dict(rows=rows, version=hashlib.sha256(saved).hexdigest(), planning=not self.mirror)

    def save(self, body):
        if not isinstance(body, dict) or not isinstance(body.get("text"), str):
            raise ValueError("Enter a description.")
        text = " ".join(body["text"].split())
        kind = body.get("kind")
        key = body.get("key")
        limit = 1000 if kind == "task" else 500
        if not text or len(text) > limit or re.search(r"[\x00-\x1f\x7f-\x9f]", text):
            raise ValueError(f"Enter between 1 and {limit} characters.")
        if self.feed.closed or self.mirror and (self.mirror.run / "results.json").exists():
            raise ValueError("This run ended. Open the planning board for the next run.")
        if kind == "note":
            rows = self.mirror and self.mirror.checklist and self.mirror.checklist.rows
            row = rows and rows.get(key)
            if not row or row["owner"] is None or not self.inbox:
                raise ValueError("No worker is assigned to this task.")
            owner = self.mirror.team[row["owner"]]["id"]
            if owner != body.get("owner") or row["state"] in ("Verified", "Stopped"):
                raise ValueError("Worker or task state changed. Refresh the board.")
            directory = self.inbox / self.mirror.run.name
            directory.mkdir(exist_ok=True)
            if directory.resolve() != directory.absolute():
                raise ValueError("Invalid run folder.")
            import lab

            lab.save(
                directory / (secrets.token_hex(12) + ".json"),
                dict(key=key, owner=owner, text=text, resume=body.get("resume") is True),
            )
            return dict(message="Sent to the controller. The note appears when posted.")
        if kind == "pin":
            import lab

            data = control.notes(self.root)
            data["pins"].append(dict(to=body.get("to"), text=text))
            lab.save(self.root / "Pinboard.json", control.board(data))
            if not self.mirror:
                self.feed.emit("pinboard", pins=data["pins"])
            return dict(message="Saved to the shared pinboard.")
        if kind not in ("task", "draft-note"):
            raise ValueError("Unknown action.")
        saved = tasks.read_tasks(self.root)
        if hashlib.sha256(saved).hexdigest() != body.get("version"):
            raise ValueError("Tasks.md changed. Refresh the board before saving.")
        if kind == "draft-note" and not any(r["key"] == key for r in self.state()["rows"]):
            raise ValueError("Task no longer available.")
        rows = update_file(self.root, saved, text, key if kind == "draft-note" else None)
        changed = rows[-1] if kind == "task" else rows[int(key[1:]) - 1]
        self.future.append((changed["key"], changed["title"]))
        state = self.state()
        self.feed.emit("drafts", rows=state["rows"], version=state["version"])
        return dict(message="Saved to Tasks.md for the next run.", **state)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, data, mime="application/json"):
        if not isinstance(data, bytes):
            data = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        )
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def route(self):
        board = self.server.board
        if self.headers.get("Host") != board.host or not self.path.startswith(board.prefix):
            return ""
        return self.path[len(board.prefix) :].split("?")[0]

    def do_GET(self):
        name = self.route()
        b = self.server.board
        if name == "state":
            try:
                with LOCK:
                    self.reply(200, b.state())
            except (ValueError, OSError) as e:
                self.reply(409, dict(error=str(e)))
            return
        if name not in ASSETS and not re.fullmatch(r"feed(?:-\d+)?\.js", name):
            return self.reply(404, {})
        path = (BASE if name == "UE59-Documentation.html" else b.feed.out) / name
        try:
            if path.resolve() != path.absolute():
                raise ValueError()
            data = path.read_bytes()
        except (OSError, ValueError):
            return self.reply(404, {})
        self.reply(200, data, TYPES[path.suffix])

    def do_POST(self):
        b = self.server.board
        if (
            self.route() != "save"
            or self.headers.get("Origin") != "http://" + b.host
            or self.headers.get_content_type() != "application/json"
        ):
            return self.reply(403, {})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192:
                raise ValueError("Invalid request size.")
            body = json.loads(self.rfile.read(size))
            with LOCK:
                result = b.save(body)
            self.reply(200, result)
        except (ValueError, OSError, TypeError, RecursionError) as e:
            self.reply(409, dict(error=str(e)))


def planning(root):
    from Swarmstead.studio import Feed

    with tempfile.TemporaryDirectory() as temp:
        feed = Feed(temp, True, False)
        board = Board(root, feed)
        try:
            feed.emit("planning")
            board.state()  # Validate Tasks.md before opening the browser.
            feed.emit("pinboard", pins=control.notes(root)["pins"])
            board.start()
            input("Keep this window open while planning. Press Enter to return to the menu.")
        finally:
            board.close()
