"""Local tests. No network, model, project or editor required."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import lab
from Swarmstead import studio


def read_chunk(path):
    script = path.read_text(encoding="ascii")
    return json.loads("[" + script.removeprefix("window.receive(").removesuffix(");") + "]")


class LabTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="Lab spaces \u03bb ")
        self.addCleanup(temp.cleanup)
        self.d = Path(temp.name)

    def test_chunks(self):
        feed = studio.Feed(self.d, True, False)
        for n in range(1000):
            feed.emit("stage", msg=f"<script> {n}")
        feed.emit("done", href="results.html")
        feed.emit("error", msg="race")
        files = [self.d/"feed.js", *self.d.glob("feed-[0-9]*.js")]
        self.assertEqual(32, len(files))
        events = []
        for base, chunk in sorted(map(read_chunk, files)):
            self.assertEqual(base, len(events))
            self.assertLessEqual(len(chunk), 32)
            events.extend(chunk)
        self.assertEqual(1002, len(events))
        self.assertEqual("done", events[-1]["kind"])
        self.assertNotIn("<", feed.publish())

    def test_tail(self):
        p = self.d / "board.jsonl"
        t = studio.Tail()
        self.assertEqual([], list(t.rows(p)))
        p.write_bytes(b'not-json\n[]\n{"n":1}\n{"n":')
        self.assertEqual([{"n":1}], list(t.rows(p)))
        with p.open("ab") as f:
            f.write(b'2}\n')
        self.assertEqual([{"n":2}], list(t.rows(p)))
        p.write_bytes(b'{"n":3}\n')
        self.assertEqual([{"n":3}], list(t.rows(p)))

    def test_watch_close(self):
        runs = self.d / "live"
        close = studio.watch_pi(self.d, runs, True)
        run = self.d / ".pi/swarms/test"
        run.mkdir(parents=True)
        lab.save(run / "plan.json", {"members":[None, {"id":"a"}, {"id":"v","role":"verifier"}]})
        lab.save(run / "members.json", {"members":{"a":{"state":"waiting","usage":{"output":"?"}}}})
        (run / "board.jsonl").write_bytes(b'{\nnull\n{"from":"a","text":"handoff <x>","to":"v"}\n')
        msg = {"message":{"role":"assistant","content":[None,{"type":"toolCall","name":"bash",
                                                               "arguments":{"command":"private"}}]}}
        lab.write(run / "sessions/a-2/turn.jsonl", json.dumps(msg)+"\n")
        lab.write(run / "sessions/v.jsonl", '{"role":"assistant","content":"ack"}\n')
        lab.save(run / "results.json", {"outcome":"stopped"})
        close()
        out = next(runs.iterdir())
        events = read_chunk(out / "feed.js")[1]
        self.assertEqual(["error"], [e["kind"] for e in events if e["kind"] in ("done","error")])
        self.assertNotIn("private", str(events))
        self.assertIn("ack", str(events))
        self.assertIn("bash", str(events))
        self.assertEqual([1], next(e["to"] for e in events if e["kind"] == "post"))
        self.assertIn("&lt;x&gt;", (out/"results.html").read_text("utf8"))

    def test_profile(self):
        server = SimpleNamespace(key="unique-secret", ctx=32768, port=32123)
        with patch.dict(os.environ, {"OPENAI_API_KEY":"never", "HTTPS_PROXY":"never"}), patch.object(lab, "node", return_value="node"):
            args, env = lab.pi_command(self.d, server, tools=False)
        self.assertIn("--no-mcp", args)
        self.assertIn("--no-tools", args)
        self.assertNotIn("never", env.values())
        self.assertEqual("1", env["PI_OFFLINE"])
        self.assertFalse(any(server.key in f.read_text("utf8") for f in self.d.glob("*.json")))
        providers = studio.read_json(self.d/"models.json")["providers"]
        self.assertEqual(["llamacpp"], list(providers))
        self.assertEqual("http://127.0.0.1:32123/v1", providers["llamacpp"]["baseUrl"])
        self.assertEqual({}, studio.read_json(self.d/"mcp.json")["mcpServers"])

    def test_cleanup(self):
        for failure in (KeyboardInterrupt, RuntimeError):
            with self.assertRaises(failure):
                with lab.managed([sys.executable, "-c", "import time;time.sleep(60)"]) as proc:
                    raise failure()
            self.assertIsNotNone(proc.poll())

    def test_rotation(self):
        path = self.d / "log"
        for n in range(6):
            path.write_text(str(n))
            lab.rotate(path, 1)
        self.assertEqual(["5","4","3"], [Path(f"{path}.{n}").read_text() for n in (1,2,3)])
        self.assertFalse(Path(f"{path}.4").exists())

    def test_push_worktrees(self):
        self.exercise_worktrees(True)

    def test_worktree_lineage(self):
        self.exercise_worktrees(False)

    def exercise_worktrees(self, push):
        repo = self.d / "playground"
        lab.prepare_workspace(repo)
        def git(folder, *args):
            return subprocess.check_output(["git", *args],cwd=folder,env=lab.child_env(),
                                           encoding="utf8",timeout=20).strip()
        team = "swarm/test/main"
        start = git(repo, "rev-parse", "HEAD")
        git(repo, "branch", team)
        for name in ("builder","qa"):
            git(repo, "worktree", "add", "-q", "-b", "swarm/test/"+name, str(self.d/name), team)
        for name in ("builder","qa"):
            work = self.d / name
            (work / name).write_text(name)
            git(work, "add", name)
            git(work, "commit", "-qm", name)
            git(work, "rebase", team)
            if push:
                p = subprocess.run(["git","push",".","HEAD:"+team],cwd=work,env=lab.child_env(),
                                   capture_output=True,encoding="utf8",timeout=20)
                if p.returncode and "NtCreateDirectoryObject" in p.stderr:
                    self.skipTest("Git Bash refused to start in the Windows sandbox")
                self.assertEqual(p.returncode,0,p.stderr)
            else:
                # Test fixture only. Simulate a fast-forward independent of the push transport.
                old = git(repo, "rev-parse", team)
                new = git(work, "rev-parse", "HEAD")
                git(repo, "merge-base", "--is-ancestor", old, new)
                git(repo, "update-ref", "refs/heads/"+team, new, old)
            git(work, "merge-base", "--is-ancestor", "HEAD", team)
        self.assertEqual(start, git(repo, "rev-parse", "HEAD"))
        self.assertEqual("2", git(repo, "rev-list", "--count", start+".."+team))
        self.assertEqual(lab.control.settings(lab.ROOT)["slots"],
                         studio.read_json(repo/".pi/swarm.json")["maxActiveTurns"])

    def test_refuse_unrelated_files(self):
        (self.d/"personal.txt").touch()
        with self.assertRaises(RuntimeError):
            lab.prepare_workspace(self.d)
        self.assertFalse((self.d/".git").exists())


if __name__ == "__main__":
    unittest.main()
