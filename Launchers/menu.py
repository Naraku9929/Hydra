"""Windows front door for the grouped Swarm Lab shortcuts."""
from itertools import zip_longest
import os
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
# Menu input only selects entries from this list. Never pass typed text to cmd.
GROUPS = {
    "Swarm": [
        ("Run tasks", "Run Tasks"),
        ("Edit tasks", "Edit Tasks"),
        ("Swarm Control and pinboard", "Swarm Control"),
        ("Open Pi Swarm", "Open Pi Swarm"),
        ("Chat without tools", "Pi - no tools"),
    ],
    "Unreal": [
        ("Check Unreal connection", "Check Unreal"),
        ("Review project", "Review project"),
        ("Live project review", "Live project review"),
        ("Run Unreal combat tests", "Run Unreal combat tests"),
        ("Open Pi with Unreal MCP", "../Maintenance/Lab", "pi-mcp"),
    ],
    "Benchmarks": [
        ("Run swarm test", "Run swarm test"),
        ("Live timing test", "Live timing test"),
        ("Full UE 5.9 suite", "Live UE59 swarm"),
        ("Epic questions only", "Epic-Only"),
        ("Original 24 questions", "Original-24"),
        ("Single questions", "Run-Single-Questions"),
        ("Check reference sets", "Run-UE59-Tests", "--check"),
    ],
    "Maintenance": [
        ("Verify installation", "Repair installation"),
        ("Check Pi registration", "Lab", "probe"),
        ("Preview self-improvement", "Self Improve", "--check"),
        ("Self Improve", "Self Improve"),
        ("Validate and run UE 5.9 suite", "Install-and-Run"),
    ],
}


def menu():
    choices = {}
    columns = [[], []]
    for index, (group, items) in enumerate(GROUPS.items()):
        column = columns[index // 2]
        column.extend(["", group.upper()])
        for label, shortcut, *args in items:
            key = str(len(choices) + 1)
            choices[key] = (Path("Launchers") / group / (shortcut + ".cmd"), *args)
            column.append(f"  {key:>2}   {label}")
    # Keep the existing numbered shortcuts stable and show the board beside Run tasks.
    key = str(len(choices) + 1)
    choices[key] = (Path("Launchers/Maintenance/Lab.cmd"), "board")
    columns[0].insert(2 + len(GROUPS["Swarm"]), f"  {key:>2}   Open task pinboard")
    print("\n  SWARMSTEAD    /    Local Swarm Lab")
    for left, right in zip_longest(*columns, fillvalue=""):
        print(f"  {left:37}  {right}")
    print("\n   0   Exit")
    return choices


def main():
    while True:
        choices = menu()
        while True:
            try:
                choice = input("\n  Select an action > ").strip().lower()
            except (EOFError, KeyboardInterrupt):
                return
            if choice in ("0", "q", "exit"):
                return
            if choice in choices:
                break
            print(f"  Enter 1 to {len(choices)}, or 0 to exit.")
        path, *args = choices[choice]
        print(f"\n  Opening {path.stem}...\n", flush=True)
        try:
            result = subprocess.run(
                [os.environ["COMSPEC"], "/d", "/c", "call", str(path), *args],
                cwd=ROOT, env={**os.environ, "SWARM_NO_PAUSE": "1"})
            if result.returncode:
                print(f"  {path.stem} exited with code {result.returncode}.")
        except OSError as exc:
            print(f"  Could not open {path}: {exc}")
        except KeyboardInterrupt:
            print("\n  Interrupted.")


if __name__ == "__main__":
    main()
