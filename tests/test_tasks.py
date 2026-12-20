"""Use a disposable workspace. Never launch workers or a model."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, MagicMock
from types import SimpleNamespace

import lab
from Swarmstead import tasks, studio

SOURCE = """# Calculator
Offline only
1. Add calc.py.
   Preserve negative numbers.
- [X] Already done
  Skip this detail.
- [ ] Write tests.
* Design the dashboard.
[ ] Document usage.
"""


class TaskTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="Tasks with spaces ")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        (self.root/"Tasks.example.md").write_bytes((lab.ROOT/"Tasks.example.md").read_bytes())

    def test_list_and_assignments(self):
        p = tasks.make_plan("\ufeff" + SOURCE)
        self.assertEqual(["builder", "qa", "ui", "docs", "verifier"], [m["id"] for m in p["members"]])
        self.assertIn("T01. Add calc.py. Preserve negative numbers.", p["goal"])
        self.assertIn("Offline only", p["goal"])
        self.assertNotIn("Skip", str(p))
        self.assertNotIn("Already done", str(p))
        self.assertEqual("readonly", p["members"][-1]["workspace"])
        self.assertTrue(all(m["workspace"]=="worktree" for m in p["members"][:-1]))

    def test_one_off_and_private_file(self):
        with patch("builtins.input", return_value="Build λ & test"), patch("builtins.print"):
            plan = tasks.prepare(self.root)
        self.assertEqual(plan["goal"], "T01. Build λ & test")
        self.assertEqual([], tasks.parse((self.root/"Tasks.md").read_text("utf8"))[1])
        (self.root/"Tasks.md").write_text(SOURCE, encoding="utf-8-sig")
        with patch("builtins.print"):
            tasks.prepare(self.root)
        self.assertEqual(SOURCE, tasks.private_file(self.root).read_text("utf-8-sig"))

    def test_invalid(self):
        for text in ("", "<!-- sample -->", "Goal\n- [x] Completed", "- [ ]", "\x1b[2J", "- a\n"*31, "a"*6001):
            with self.subTest(text=text[:15]), self.assertRaises(ValueError):
                tasks.make_plan(text)

    def test_cancel_before_server(self):
        with patch.object(lab, "ROOT", self.root), patch("builtins.print"), \
             patch("builtins.input", side_effect=["Do something", ""]), \
             patch.object(lab, "serve") as serve, self.assertRaisesRegex(RuntimeError,"Cancelled"):
            lab.main(["tasks"])
        serve.assert_not_called()
        self.assertFalse((self.root/"pi-playground").exists())

    def test_private_plan_never_in_shell(self):
        folder = self.root / "pi-playground"
        folder.mkdir()
        plan = tasks.make_plan("Δ & echo %PATH% | example")
        proc = MagicMock()
        proc.return_value.__enter__.return_value.wait.return_value = 0
        def inspect():
            argv = proc.call_args.args[0]
            self.assertIn("--no-mcp", argv)
            self.assertNotIn("%PATH%", str(argv))
            self.assertTrue(argv[-1].startswith("/swarm plan "))
            path = folder / argv[-1].removeprefix("/swarm plan ")
            self.assertEqual(plan, json.loads(path.read_text("utf8")))
            return 0
        proc.return_value.__enter__.return_value.wait.side_effect = inspect
        with patch.object(lab, "managed", proc), patch.object(lab, "node", return_value="node"), \
             patch.object(lab, "ROOT", self.root), patch.object(lab,"configure"), \
             patch.dict(os.environ, {"SWARM_NO_DASHBOARD":"1"}):
            lab.interactive(SimpleNamespace(key="test",port=1),folder,task_plan=plan)
        self.assertFalse(list(self.root.rglob("tasks.json")))

    def test_evidence(self):
        plan = tasks.make_plan("- Add a.py\n- Add b.py\n- Write tests")
        feed = studio.Feed(self.root/"live", True, False)
        mirror = studio.Mirror(self.root, feed, plan, plan["members"])
        rows = mirror.checklist.rows
        sha = "a"*40
        def post(who, text, kind="message"):
            with (self.root/"board.jsonl").open("a", encoding="utf8") as out:
                out.write(json.dumps({"from":who,"text":text,"kind":kind})+"\n")
            mirror.scan()
        post("builder","START T01")
        post("qa", "LANDED "+sha+" T01")
        self.assertEqual(rows["T01"]["state"],"Working")
        post("builder","BLOCKED T02 token=private")
        self.assertNotIn("private",rows["T02"]["detail"])
        post("builder","LANDED abc123 T01")
        self.assertEqual(rows["T01"]["state"],"Working")
        post("builder","LANDED "+sha+" T01")
        self.assertEqual(rows["T02"]["state"],"Blocked")
        post("verifier","PASS "+sha,"result")
        mirror.finish({"outcome":"done","branch":{"commit":"b"*40}})
        self.assertEqual(rows["T01"]["state"],"Landed")
        self.assertEqual(rows["T03"]["state"],"Unconfirmed")

    def test_finish_requires_current_tip(self):
        for ok, blocked, expected in [(True, False, "Verified"), (False, False, "Landed"), (True, True, "Landed")]:
            plan = tasks.make_plan("Add a calculator")
            feed = studio.Feed(self.root/"run", True, False)
            mirror = studio.Mirror(self.root,feed,plan,plan["members"])
            mirror.checklist.post(0,"message","LANDED "+"f"*40)
            mirror.checklist.post(1,"result","PASS "+"f"*40)
            mirror.finish(dict(outcome="done" if ok else "failed",earlyFinish=blocked,branch=dict(commit="f"*40)))
            self.assertEqual(expected,mirror.checklist.rows["T01"]["state"])
