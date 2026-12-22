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

    def test_reload_after_save_while_prompt_is_open(self):
        for reply in ("Tasks.md", "", r".\TASKS.md", '"Tasks.md"', str(self.root/"Tasks.md")):
            path = tasks.private_file(self.root)
            path.write_text("<!-- instructions -->", encoding="utf8")
            def save_and_reply(prompt):
                path.write_text("- [ ] [files: demo.py] Implement demo\n"
                                "- [ ] [files: test_demo.py] Write unit tests", encoding="utf-8-sig")
                return reply
            with self.subTest(reply=reply), patch("builtins.input", side_effect=save_and_reply), patch("builtins.print"):
                plan, saved = tasks.prepare_run(self.root)
                self.assertEqual([m["id"] for m in plan["members"]], ["builder","qa","verifier"])
                self.assertEqual(saved, path.read_bytes())

    def test_no_filename_only_task(self):
        with patch("builtins.input",return_value="Tasks.md"), self.assertRaisesRegex(ValueError,"still empty"):
            tasks.prepare(self.root)
        with self.assertRaisesRegex(ValueError,"filename"):
            tasks.make_plan("Tasks.md")

    def test_ue_task_requires_marker_project_and_approval(self):
        project = self.root / "Demo.uproject"
        project.write_text("{}")
        source = f"<!-- UE-MCP: {project.as_posix()} -->\n- [ ] Build a level".encode()
        meta = {"projectFile":project.as_posix(), "engineVersion":"5.9.0", "instanceId":"demo"}
        info = {"serverInfo":{"name":"unreal-mcp"},
                "_meta":{"com.epicgames.unrealengine/instance":meta}}
        tools = ["list_toolsets", "describe_toolsets", "describe_tools", "call_tool"]
        with patch.object(lab, "mcp_info", return_value=(info, tools)) as discover, \
             patch.object(lab, "confirm") as consent:
            self.assertIsNone(lab.approve_task_editor(b"- [ ] Ordinary task"))
            discover.assert_not_called()
            with self.assertRaises(RuntimeError):
                lab.approve_task_editor(source.replace(b"Demo.uproject", b"Other.uproject"))
            consent.assert_not_called()
            self.assertEqual(lab.approve_task_editor(source)["instance"], "demo")
            self.assertEqual(consent.call_args.args[1], "MCP")
            extra = b"\n<!-- UE-ASSETS: /Game/Demo L_Test:World BP_Test:Blueprint -->\n<!-- BLENDER: 127.0.0.1:55558 -->"
            with patch.object(lab, "blender_info", return_value={"name": "Studio"}):
                target = lab.approve_task_editor(source + extra)
                self.assertEqual(target["folder"], "/Game/Demo")
                self.assertEqual(target["required"], {"L_Test":"World","BP_Test":"Blueprint"})
                self.assertEqual(target["blender"], "Studio")
                self.assertIn("55558", consent.call_args.args[0])
            with patch.object(lab, "blender_info", side_effect=OSError("offline")):
                self.assertNotIn("blender", lab.approve_task_editor(source + extra))
            with self.assertRaisesRegex(ValueError, "UE-ASSETS"):
                lab.approve_task_editor(source + extra.replace(b"/Game/Demo", b"/Game/../Other"))
            consent.side_effect = RuntimeError("Cancelled")
            with self.assertRaisesRegex(RuntimeError, "Cancelled"):
                lab.approve_task_editor(source)

    def test_changed_preview_stops_before_model(self):
        path = tasks.private_file(self.root)
        path.write_text("Original task",encoding="utf8")
        def save_after_preview(prompt):
            path.write_text("Updated task",encoding="utf8")
            return "TOOLS"
        with patch.object(lab,"ROOT",self.root), patch("builtins.print"), \
                patch("builtins.input",side_effect=save_after_preview), patch.object(lab,"serve") as serve, \
                self.assertRaisesRegex(RuntimeError,"changed since the preview"):
            lab.main(["tasks"])
        serve.assert_not_called()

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

    def test_git_receipts_override_chat_and_preserve_previous_checkpoint(self):
        plan = tasks.make_plan("- Build foundation\n- Build logic\n- Write tests")
        plan["gitProgress"] = True
        mirror = studio.Mirror(self.root, studio.Feed(self.root/"live", True, False), plan, plan["members"])
        rows = mirror.checklist.rows
        head = "f"*40
        with (self.root/"board.jsonl").open("w", encoding="utf8") as out:
            out.write(json.dumps({"from":"builder","text":"LANDED "+head+" T01 T02"})+"\n")
        mirror.scan()
        self.assertNotEqual(rows["T01"]["state"],"Landed")
        progress = {"head":head,"confirmed":{"T01":head},"passed":False}
        (self.root/"progress.json").write_text(json.dumps(progress),encoding="utf8")
        mirror.scan()
        mirror.checklist.post(0,"message","BLOCKED Watchdog",git_progress=True)
        self.assertEqual(rows["T01"]["state"],"Landed")
        self.assertEqual(rows["T02"]["state"],"Blocked")
        self.assertFalse(mirror.checklist.passed)
        progress.update(passed=True,confirmed={"T01":head,"T02":head,"T03":head})
        (self.root/"progress.json").write_text(json.dumps(progress),encoding="utf8")
        mirror.finish({"outcome":"done","branch":{"commit":head}})
        self.assertTrue(all(row["state"]=="Verified" for row in rows.values()))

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
