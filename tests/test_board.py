"""Exercise the local task board without starting Pi or touching the user's list."""

import http.client
import json
import tempfile
import unittest
from pathlib import Path

from Swarmstead import board, control, studio, tasks


class BoardTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.path = self.root / "Tasks.md"
        self.source = (
            b"\xef\xbb\xbf<!-- lab\r\nnotes -->\r\n# Demo\r\n"
            b"- [x] Done\r\n- [ ] Add helper\r\n  in demo.py\r\n"
            b"- [ ] Write tests for helper\r\n"
        )
        self.path.write_bytes(self.source)

    def open_board(self, live=False):
        feed = studio.Feed(self.root / "view", True, False)
        mirror = None
        if live:
            plan = tasks.make_plan(self.source.decode("utf8"))
            team = [dict(role="coordinator", id="coordinator")] + plan["members"]
            mirror = studio.Mirror(self.root, feed, plan, team)
        self.app = board.Board(self.root, feed, mirror, self.root)
        self.addCleanup(self.app.close)
        self.app.start(quiet=True)
        self.version = self.app.state()["version"]

    def send(self, body, status=200, origin=None):
        app = self.app
        client = http.client.HTTPConnection(app.host, timeout=5)
        try:
            client.request(
                "POST",
                app.prefix + "save",
                json.dumps(body),
                {"Content-Type": "application/json", "Origin": origin or "http://" + app.host},
            )
            reply = client.getresponse()
            data = json.loads(reply.read())
            self.assertEqual(status, reply.status, data)
            return data
        finally:
            client.close()

    def test_planning_note_and_append_preserve_markdown(self):
        self.open_board()
        note = dict(kind="draft-note", key="T01", text="Document the UI.", version=self.version)
        self.send(note, 403, "http://example.invalid")
        self.assertEqual(self.source, self.path.read_bytes())
        data = self.send(note)
        self.assertEqual(["builder", "qa"], [row["owner"] for row in data["rows"]])
        expected = self.source.replace(b"in demo.py", b"in demo.py [Post-it] Document the UI.")
        self.assertEqual(expected, self.path.read_bytes())
        self.send(note, 409)
        self.send(dict(kind="task", version=data["version"], text="Write README.md."))
        self.assertEqual(expected + b"- [ ] Write README.md.\r\n", self.path.read_bytes())
        self.assertEqual("docs", self.app.state()["rows"][-1]["owner"])

    def test_plain_prompt_checked_and_empty_list(self):
        for saved, count in [(b"Build a helper", 2), (b"- [x] Finished", 1), (b"", 1)]:
            self.path.write_bytes(saved)
            rows = board.update_file(self.root, saved, "Add logging")
            self.assertEqual(count, len(rows))
            self.assertIn(saved, self.path.read_bytes())

    def test_live_task_and_worker_note(self):
        self.open_board(True)
        state = self.send(dict(kind="task", text="Document usage", version=self.version))
        self.assertEqual(["T03"], [r["key"] for r in state["rows"]])
        self.assertEqual(["T01", "T02"], list(self.app.mirror.checklist.rows))
        self.send(dict(kind="draft-note", key="T01", text="wrong list", version=state["version"]), 409)
        note = dict(kind="note", text="Check input limits", key="T02", owner="qa", resume=True)
        self.send({**note, "owner": "builder"}, 409)
        self.send(note)
        (pending,) = (self.root / self.root.name).glob("*.json")
        self.assertEqual(
            {k: v for k, v in note.items() if k != "kind"}, json.loads(pending.read_bytes())
        )
        (self.root / "board.jsonl").write_text(
            json.dumps({"from": "user", "text": "Post-it T02 - Check input limits"}) + "\n"
        )
        self.app.mirror.board(False)
        event = self.app.feed.tail[-1]
        self.assertEqual(
            ("sticky", "T02", "Check input limits"), (event["kind"], event["key"], event["text"])
        )
        self.assertNotIn(b"Check input limits", self.path.read_bytes())
        self.app.feed.emit("done")
        self.send(note, 409)

    def test_shared_note_and_invalid_edits(self):
        self.open_board()
        self.send(dict(kind="pin", to="Everyone", text="Keep changes focused."))
        self.assertEqual("Keep changes focused.", control.notes(self.root)["pins"][0]["text"])
        for text in ("", "<!-- test -->", "x" * 1001, "[Post-it] test"):
            self.send(dict(kind="task", text=text, version=self.version), 409)
        self.assertEqual(self.source, self.path.read_bytes())
