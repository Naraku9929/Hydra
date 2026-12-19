"""Validate a complete local checkout before opening the reference tests."""
from pathlib import Path

root = Path(__file__).resolve().parents[1]
for name in ("lab.py", "lab.json", "Swarmstead/studio.html", "Swarmstead/office.js"):
    if not (root / name).is_file():
        raise SystemExit(f"Missing {name}. Keep Swarmstead with its lab.")
print("Using local installation:", root)
