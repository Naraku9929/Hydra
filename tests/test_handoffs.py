"""Evidence checks use the same board messages for every implementation."""
import unittest
from unittest.mock import Mock
from Swarmstead.checklist import Checklist

A = "a"*40
B = "b"*40


class Evidence(unittest.TestCase):
    def setUp(self):
        self.team = [dict(id="builder",role="worker",brief="T01. Build"),
                     dict(id="qa",role="worker",brief="T02. Test"),
                     dict(id="verifier",role="verifier")]
        self.reset()

    def reset(self):
        self.c = Checklist(self.team, Mock(), lambda s, n: s)
        self.post = self.c.post

    def land(self, tip=B):
        self.post(0, "message", "LANDED "+A+" T01")
        self.post(1, "message", "LANDED "+tip+" T02")
        self.post(2, "result", "PASS "+tip)

    def finish(self, tip=B, ok=True):
        self.c.finish(dict(branch=dict(commit=tip), outcome="done" if ok else "stopped"), ok)
        return [r["state"] for r in self.c.rows.values()]

    def test_full_40_and_64(self):
        for tip in (B,"a"*64):
            self.reset()
            self.land(tip)
            self.assertEqual(self.finish(tip), ["Verified"]*2)

    def test_incomplete(self):
        self.post(0,"message","LANDED "+A+" T01")
        self.post(2,"result","PASS "+A)
        self.assertNotIn("Verified", self.finish(A))

    def test_block_after_pass(self):
        self.land()
        self.post(2,"message","BLOCKED integration failed")
        self.assertEqual(self.finish(),["Blocked"]*2)

    def test_targeted_block(self):
        self.land()
        self.post(2,"message","BLOCKED T02 wrong result")
        self.assertEqual(self.finish(),["Landed","Blocked"])

    def test_worker_block(self):
        self.land()
        self.post(1,"message","BLOCKED T02 regression")
        self.assertNotIn("Verified",self.finish())

    def test_ambiguous_landing(self):
        self.team[0]["brief"] += "\nT03. More work"
        self.reset()
        self.post(0,"message","LANDED "+A)
        self.assertNotIn("Landed",self.finish())

    def test_duplicate(self):
        self.team[1]["brief"] += "\nT01. Duplicate"
        self.reset()
        self.land()
        self.assertEqual(self.finish(),["Conflict","Landed"])

    def test_stale(self):
        self.land()
        self.assertNotIn("Verified", self.finish(A))

    def test_stopped(self):
        self.land()
        self.assertNotIn("Verified", self.finish(ok=False))

    def test_pass_is_a_result(self):
        self.land()
        self.post(1,"message","START T02")
        self.post(1,"message","LANDED "+B+" T02")
        self.post(2,"message","PASS "+B)
        self.assertNotIn("Verified",self.finish())

    def test_verifier_cannot_land(self):
        self.post(2,"message","LANDED "+A+" T01")
        self.assertNotIn("Landed",self.finish())

    def test_recovery(self):
        self.land()
        self.post(2,"message","BLOCKED T02 bad test")
        self.post(1,"message","LANDED "+B+" T02 fixed")
        self.post(2,"result","PASS "+B)
        self.assertEqual(self.finish(),["Verified"]*2)
