"""Offline tests for reviewing a local team branch. All commits are disposable."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import lab
import self_improve as improve


class GateTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="Review gate ")
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.repo = self.base/"source"
        lab.prepare_workspace(self.repo)
        self.git = lambda *args: improve.git(self.repo, *args).decode().strip()
        self.file = self.repo/improve.TARGET
        self.file.parent.mkdir()
        self.file.write_bytes(b"original = True\n")
        self.git("add", "--", improve.TARGET)
        self.git("commit","-qm","Fixture")
        self.start = self.git("rev-parse","HEAD")
        self.plan = improve.make_review(["test_heading"])
        self.run = self.repo/".pi/swarms"/(self.plan["id"]+"-fixture")
        self.run.mkdir(parents=True)
        self.ref = "swarm/"+self.run.name+"/main"

    def simulate(self, content=b"updated = True\n", extra=False):
        self.git("switch", "-qc", self.ref)
        self.file.write_bytes(content)
        if extra:
            (self.repo/"extra.txt").write_bytes(b"unrelated")
            self.git("add","--","extra.txt")
        self.git("commit","-qam","Synthetic candidate")
        tip = self.git("rev-parse","HEAD")
        self.git("switch","-q","main")
        self.results = dict(outcome="done", branch=dict(commit=tip))
        self.posts = [{"from":"builder","kind":"message","text":"LANDED "+tip+" T01"},
                      {"from":"verifier","kind":"result","text":"PASS "+tip}]
        return tip

    def check(self):
        lab.save(self.run/"results.json", self.results)
        lab.write(self.run/"board.jsonl","".join(json.dumps(p)+"\n" for p in self.posts))
        return improve.candidate(self.repo, self.start, self.plan)

    def test_approved_tip(self):
        tip = self.simulate()
        actual,body,diff = self.check()
        self.assertEqual((actual,body),(tip,b"updated = True\n"))
        self.assertIn(b"+updated = True",diff)
        self.assertEqual(self.git("rev-parse","HEAD"),self.start)
        self.assertEqual(self.file.read_bytes(),b"original = True\n")

    def test_refuse_stopped_early_or_no_pass(self):
        self.simulate()
        for status in (dict(outcome="stopped"),dict(earlyFinish={"blocker":"None yet"}),
                       dict(cannotGoOn={"reason":"stalled"})):
            with patch.dict(self.results,status),self.assertRaises(ValueError):
                self.check()
        self.posts.pop()
        with self.assertRaisesRegex(ValueError, "verifier"):
            self.check()

    def test_stale_handoff(self):
        self.simulate()
        self.posts[0]["text"]="LANDED "+self.start+" T01"
        with self.assertRaisesRegex(ValueError,"stale"):
            self.check()

    def test_out_of_scope(self):
        self.simulate(extra=True)
        with self.assertRaisesRegex(ValueError,"Unexpected paths"):
            self.check()

    def test_conflict(self):
        self.simulate(b"<<<<<<< HEAD\nx = 1\n=======\nx = 2\n>>>>>>> team\n")
        import subprocess
        with self.assertRaises((subprocess.CalledProcessError,ValueError)):
            self.check()

    def test_cache_ignored(self):
        self.assertEqual(self.git("check-ignore","tests/__pycache__/sample.pyc"),
                         "tests/__pycache__/sample.pyc")
