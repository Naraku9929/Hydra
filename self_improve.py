"""One measured parser improvement per manually approved, offline review."""
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import lab
from improve_checks import ParserChecks
from Swarmstead import studio
from Swarmstead.checklist import Checklist
from Swarmstead.tasks import make_plan

TARGET = "Swarmstead/tasks.py"
FILES = (TARGET, "Swarmstead/checklist.py", "Swarmstead/studio.py", "Swarmstead/studio.html",
         "Swarmstead/control.py", "Swarmstead/routing.js", "Swarmstead/pinboard.js", "Swarmstead/board.css",
         "Swarmstead/office.js", "Swarmstead/feed-reader.js", "Swarmstead/tiles.js",
         "Swarmstead/cast.js", "Swarmstead/Pixelify.ttf", "Swarmstead/OFL.txt",
         "Swarmstead/actors.png", "Swarmstead/backs.png", "Swarmstead/portraits.png",
         "Swarmstead/workshop.jpg", "lab.py", "Tasks.example.md", "tests/test_tasks.py",
         "tests/test_handoffs.py", "improve_checks.py")


def git(repo, *args):
    return subprocess.check_output(["git.exe", "--no-optional-locks", "-c", "core.autocrlf=false",
                                    *args], cwd=repo, env=lab.child_env(), timeout=60)


def require(test, message):
    if not test:
        raise ValueError(message)


def installed():
    require(not git(ROOT, "status", "--porcelain", "-uno"), "Commit or set aside tracked lab edits first.")
    require(git(ROOT, "branch", "--show-current").strip() == b"improve/swarmstead-offline",
            "Run from the installed improvement branch.")
    return git(ROOT, "rev-parse", "HEAD").decode().strip()


def measure():
    failures = []
    for name in unittest.defaultTestLoader.getTestCaseNames(ParserChecks):
        case = ParserChecks(name)
        result = case.run()
        require(not result.errors, f"Cannot measure {name}. Check the installed parser.")
        print("PASS" if result.wasSuccessful() else "FAIL", name, "-", case.shortDescription())
        if result.failures:
            failures.append(name)
    return failures


def make_review(failures):
    name = failures[0]
    goal = ParserChecks(name).shortDescription()
    checks = "python -B improve_checks.py " + " ".join(
        "ParserChecks." + n for n in unittest.defaultTestLoader.getTestCaseNames(ParserChecks)
        if n == name or n not in failures)
    checks += ' && python -B -m unittest discover -s tests -v'
    # One owner, one editable file. The verifier is a separate member.
    plan = make_plan("Fix one failing parser check. Touch only Swarmstead/tasks.py. "
                     "No dependencies, downloads, unrelated refactoring or changes to tests. "
                     "Use repo-relative paths and never switch branches. Required checks: " + checks +
                     "\n- [ ] Fix " + name + ". " + goal)
    worker, verifier = plan["members"]
    worker.update(id="builder", brief=f"T01. Edit only {TARGET}. {goal}\n"
                  f"Read improve_checks.py. Fix {name} with a small change. Run {checks}. "
                  "Commit just that file. Rebase, retest and push to the local team ref. "
                  "Post LANDED <full SHA> T01 and test results to coordinator and verifier. "
                  "After one failed retry post BLOCKED T01 with the error and park.")
    verifier["brief"] = ("Wait for a new team commit. Independently check only " + TARGET +
                         " changed. Run " + checks + ". If successful send kind=result to coordinator "
                         "starting PASS <full current SHA>. Otherwise report BLOCKED T01 with the failure.")
    return plan


def snapshot(out, revision):
    repo = out/"source"
    lab.prepare_workspace(repo)
    git(repo, "config", "--local", "core.autocrlf", "false")
    policy = repo/".pi/swarm.json"
    settings = studio.read_json(policy)
    settings.update(timeLimitMinutes=30, warnMinutes=5, finalMinutes=2)
    lab.save(policy, settings)
    for name in FILES:
        dest = repo/name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(git(ROOT, "show", revision + ":" + name))
    lab.save(repo/"lab.json", dict(home=".", project="unused/empty", engine="unused",
                                  books="unused", reviewSource="unused", testPrefix="local",
                                  engineVersion="5.9.0", changelist=0, mcpPort=1))
    git(repo, "add", "--", *FILES, "lab.json")
    git(repo, "commit", "-qm", "Parser review of " + revision)
    return repo, git(repo, "rev-parse", "HEAD").decode().strip()


def candidate(repo, start, plan):
    """Read the actual team branch and the controller's saved evidence. No candidate code runs here."""
    runs = [p for p in (repo/".pi/swarms").glob(plan["id"]+"-*") if p.is_dir()]
    require(len(runs) == 1, "Expected one approved task run.")
    run = runs[0]
    results = studio.read_json(run/"results.json")
    require(isinstance(results, dict), "No completed results.")
    ref = "swarm/" + run.name + "/main"
    tip = git(repo, "rev-parse", "--verify", "refs/heads/"+ref).decode().strip()
    require(tip != start, "Team branch did not advance.")
    git(repo, "merge-base", "--is-ancestor", start, tip)
    require(git(repo, "branch", "--show-current").strip() == b"main" and
            git(repo, "rev-parse", "HEAD").decode().strip() == start and
            not git(repo, "status", "--porcelain"), "Snapshot checkout moved or has stray edits.")
    require(results.get("branch", {}).get("commit") == tip, "Result does not match the current team tip.")
    check = Checklist(plan["members"], Silent(), studio.clean, plan["goal"])
    for row in studio.Tail().rows(run/"board.jsonl", final=True):
        who = row.get("from")
        if who in ("builder", "verifier"):
            check.post(0 if who == "builder" else 1, row.get("kind"), studio.clean(row.get("text"), 800))
    check.finish(results, True)
    require(check.verified, check.reason)
    require(check.landings["T01"] == tip, "Builder handoff is stale.")
    require(git(repo, "diff", "--no-renames", "--name-only", "-z", start, tip)
            == TARGET.encode()+b"\0", "Unexpected paths changed or no improvement.")
    require(git(repo, "ls-tree", tip, "--", TARGET).startswith(b"100644 blob "), "Invalid file mode.")
    git(repo, "diff", "--check", start, tip)
    body = git(repo, "show", tip+":"+TARGET)
    require(len(body) < 65536 and not re.search(rb"(?m)^\s*(?:<<<<<<<|=======|>>>>>>>)", body),
            "Merge markers or excessive file size.")
    compile(body, TARGET, "exec")
    return tip, body, git(repo, "diff", "--no-ext-diff", "--no-textconv", start, tip, "--", TARGET)


class Silent:
    def emit(self, *args, **kwargs):
        pass


def validate(repo, failures):
    """Run only the selected and previously passing probes, plus the existing regression suite."""
    tests = ["ParserChecks."+n for n in unittest.defaultTestLoader.getTestCaseNames(ParserChecks)
             if n == failures[0] or n not in failures]
    for args in (["improve_checks.py", *tests], ["-m", "unittest", "discover", "-s", "tests", "-v"]):
        subprocess.run([sys.executable, "-B", "-X", "utf8", *args], cwd=repo, env=lab.child_env(),
                       timeout=90, check=True)


def review(out, repo, start, plan, revision, failures):
    tip, body, diff = candidate(repo, start, plan)
    require(installed() == revision, "Lab changed during the review.")
    patch = out/"candidate.patch"
    with patch.open("xb") as stream:
        stream.write(diff)
    print("Inspect the proposed changes in", patch, flush=True)
    lab.confirm("Run the proposed code in a fresh test copy with your Windows permissions?", "TEST")
    with tempfile.TemporaryDirectory(dir=out, ignore_cleanup_errors=True) as tmp:
        clean, _ = snapshot(Path(tmp), revision)
        (clean/TARGET).write_bytes(body)
        validate(clean, failures)
    print("Passed the failing case and the regression suite.", tip)
    lab.confirm("Commit this tested parser change to your installed improvement branch?", "APPLY")
    require(installed() == revision, "Lab changed. Nothing applied.")
    require(patch.read_bytes() == diff, "Patch changed after review.")
    for flags in (["--check"], ["--index"]):
        subprocess.run(["git.exe", "apply", *flags, "-"], cwd=ROOT, env=lab.child_env(),
                       input=diff, check=True, timeout=30)
    git(ROOT, "-c", "user.name=Swarmstead", "-c", "user.email=swarmstead@localhost.invalid",
        "commit", "-m", "Improve parser: "+failures[0], "--", TARGET)
    return "Applied " + failures[0] + " in " + installed()


def main():
    require(sys.argv[1:] in ([], ["--check"]), "Use no arguments or --check.")
    failures = measure()
    if not failures:
        print("All improvement checks pass. No swarm needed.")
        return
    plan = make_review(failures)
    print("Next:", plan["goal"])
    if sys.argv[1:]:
        return
    revision = installed()
    lab.confirm("Start one local builder and verifier with shell access in a new snapshot?", "TOOLS")
    parent = ROOT/"snapshots"
    require(parent.resolve() == parent, "Refusing redirected snapshots folder.")
    parent.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="improve-", dir=parent))
    print("Review folder:", out)
    repo, start = snapshot(out, revision)
    lab.save(out/"baseline.json", dict(revision=revision, start=start, failures=failures))
    report = "No approval or interrupted review. Inspect the snapshot."
    try:
        print("Review the plan. Once the swarm ends, quit Pi to continue.")
        try:
            with lab.serve(True, output=out) as server:
                lab.interactive(server, repo, task_plan=plan)
        except RuntimeError as exc:
            # Some Windows consoles fail on terminal shutdown after writing results.
            if not str(exc).startswith("Pi exited "):
                raise
            print(exc, "Checking saved evidence independently.")
        report = review(out, repo, start, plan, revision, failures)
    except Exception as exc:
        report = "Review stopped. " + str(exc)
        raise
    finally:
        print(report, "\nReview folder:", out)
        lab.write(out/"review.txt", report+"\n")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("Cancelled.")
    except Exception as exc:
        sys.exit(str(exc))
