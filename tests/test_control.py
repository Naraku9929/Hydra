"""Check private preferences, generated turn policy and file-only dashboard events."""
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import lab
from Swarmstead import control, studio


class ControlTests(unittest.TestCase):
    def test_explicit_paths_preserve_task_roles(self):
        from Swarmstead.tasks import make_plan
        plan = make_plan("- [ ] [files: src/calc.py] Add subtraction\n"
                         "- [ ] [files: tests/test_calc.py] Write tests for subtraction")
        self.assertEqual([m["id"] for m in plan["members"]], ["builder", "qa", "verifier"])
        self.assertIn("T02. [files: tests/test_calc.py]", plan["members"][1]["brief"])

    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="control space λ ")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.two = dict(slots=2, perSlot=0, auto=[2], assignments={"Rowan":1, "@qa":2})

    def test_capacity(self):
        control.ensure(self.root)
        self.assertEqual(control.settings(self.root), control.DEFAULT)
        self.assertEqual(control.context(control.DEFAULT,32768), 32768)
        self.assertEqual(control.context(self.two,32768), 16384)
        self.assertEqual(control.context(dict(self.two,perSlot=24576),32768), 24576)
        self.assertEqual(control.context(dict(self.two,slots=4),32768), 16384)
        for changes in [dict(auto=[]),dict(auto=[1,1]),dict(auto=[3]),dict(slots=0),dict(slots=True),
                        dict(slots=9),dict(assignments={"Nori":3}),dict(assignments={"typo":1}),
                        dict(perSlot=4096)]:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                control.validate(dict(self.two,**changes))

    def test_workspace_policy_matches_server(self):
        for name in ("swarm.json","example.json"):
            lab.write(self.root/".pi"/name,(lab.ROOT/".pi"/name).read_text("utf8"))
        lab.save(self.root/"SwarmSlots.json",self.two)
        with patch.object(lab,"ROOT",self.root):
            lab.prepare_workspace(self.root/"work")
        policy = studio.read_json(self.root/"work/.pi/swarm.json")
        self.assertEqual(policy["maxActiveTurns"],2)
        self.assertEqual(policy["merge"],"user")
        server = SimpleNamespace(port=12345,key="example",slots=2,slot_config=self.two,ctx=16384)
        with patch.object(lab,"node",return_value="node"):
            args, env = lab.pi_command(self.root/"profile",server)
        self.assertIn(str(lab.ROOT/"slot-hook.ts"),args)
        self.assertEqual(env["LAB_GUARDS"], "1")
        self.assertEqual(json.loads(env["LAB_SLOT_CONFIG"]), self.two)
        self.assertEqual(env["LAB_MODEL_PORT"], "12345")
        prompt = Path(env["PI_SWARM_MD"]).read_text("utf8")
        self.assertIn("release its slot", prompt)
        self.assertNotIn("release the one slot", prompt)
        models = studio.read_json(self.root/"profile/models.json")
        self.assertEqual(models["providers"]["llamacpp"]["models"][0]["contextWindow"],16384)

    def test_activity_only_exposes_ordered_flags(self):
        server = SimpleNamespace(port=12345,key="example",slots=2)
        rows = [dict(id=1,is_processing=True,prompt="private"),dict(id=0,is_processing=False)]
        with patch.object(lab,"request",return_value=(rows,None)) as request:
            self.assertEqual(lab.slot_activity(server),[False,True])
            for invalid in [None, [], rows[:1], [rows[0]]*2, [rows[1],dict(id=1,is_processing=1)]]:
                request.return_value = invalid,None
                self.assertIsNone(lab.slot_activity(server))
            request.side_effect = TimeoutError()
            self.assertIsNone(lab.slot_activity(server))

    def test_board_validation(self):
        path = self.root/"Pinboard.json"
        for pins in [[dict(to="bad",text="x")], [dict(to="Fern",text=" ")],
                     [dict(to="Everyone",text="x"*501)], [dict(to="Pip",text="x")]*13,
                     [dict(to="@builder",text="x"*500)]*5]:
            lab.save(path,dict(control.EMPTY,pins=pins))
            with self.assertRaises(ValueError):
                control.notes(self.root)
        path.write_bytes(b'{')
        with self.assertRaises(ValueError):
            control.ensure(self.root)
        self.assertEqual(path.read_bytes(),b'{')

    def test_watch_board(self):
        runs = self.root/"dash"
        notes = [dict(to="Pip",text="Keep <tags> and λ")]
        lab.save(self.root/"Pinboard.json",dict(control.EMPTY,pins=notes))
        close = studio.watch_pi(self.root,runs,True,slots=self.two,context=16384,board_root=self.root)
        run = self.root/".pi/swarms/sample"
        lab.save(run/"plan.json",dict(members=[dict(id="builder",role="worker")]))
        close()
        feed = next(runs.glob("*/feed.js")).read_text("ascii")
        self.assertNotIn("<tags>",feed)
        events = json.loads("["+feed.removeprefix("window.receive(").removesuffix(");")+"]")[1]
        self.assertEqual([notes],[e["pins"] for e in events if e["kind"]=="pinboard"])
        self.assertEqual(self.two,next(e["config"] for e in events if e["kind"]=="capacity"))
