"""Local, per-installation swarm preferences and human pinboard."""
import json
import re
from pathlib import Path

NAMES = ("Rowan", "Fern", "Iris", "Alder", "Pip", "Ember", "Cove", "Lark", "Bram", "Nori", "Sol", "Wren")
DEFAULT = {"slots": 1, "perSlot": 0, "auto": [1], "assignments": {}}
EMPTY = {"format": "swarmstead-pins-v1", "pins": []}
MAX_SLOTS = 8


def target(name):
    return isinstance(name, str) and (name in NAMES or re.fullmatch(r"@[a-z0-9][a-z0-9-]{0,31}", name))


def validate(data):
    if not isinstance(data, dict):
        raise ValueError("Expected a JSON object in SwarmSlots.json.")
    slots, per, auto, assignments = (data.get(k) for k in DEFAULT)
    if type(slots) is not int or not 1 <= slots <= MAX_SLOTS:
        raise ValueError("Choose between 1 and 8 Pi slots.")
    if type(per) is not int or per not in (0,16384,24576,32768):
        raise ValueError("Context per slot must be Auto (0), 16384, 24576 or 32768.")
    valid = lambda n: type(n) is int and 1 <= n <= slots
    if not isinstance(auto, list) or not auto or not all(map(valid, auto)) or len(auto)!=len(set(auto)):
        raise ValueError("Keep at least one valid slot open to Auto agents.")
    if not isinstance(assignments, dict) or any(not target(k) or not valid(v) for k,v in assignments.items()):
        raise ValueError("Assign each character or @member-id to an enabled slot.")
    return data


def board(data):
    if not isinstance(data, dict) or data.get("format") != EMPTY["format"] or not isinstance(data.get("pins"),list):
        raise ValueError("Expected a Swarmstead Pinboard.json file.")
    pins = data["pins"]
    if len(pins)>12:
        raise ValueError("Keep at most 12 notes. Remove a note first.")
    for p in pins:
        if not isinstance(p, dict) or (p.get("to") != "Everyone" and not target(p.get("to"))):
            raise ValueError("Choose Everyone, a character or @member-id.")
        if not isinstance(p.get("text"),str) or not p["text"].strip() or len(p["text"])>500:
            raise ValueError("Each pin must contain 1 to 500 characters.")
    if sum(len(p["text"]) for p in pins)>2400:
        raise ValueError("Keep notes under 2,400 characters in total to preserve model context.")
    return data


def read(root, name, fallback):
    path = Path(root)/name
    if path.is_symlink() or path.resolve() != path.absolute():
        raise ValueError("Use a regular file for " + name)
    if not path.exists():
        return json.loads(json.dumps(fallback))
    if path.stat().st_size > 65536:
        raise ValueError(name + " is too large.")
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except ValueError as exc:
        raise ValueError(f"Check {name}: {exc}") from exc


def settings(root):
    return validate(read(root, "SwarmSlots.json", DEFAULT))


def notes(root):
    return board(read(root, "Pinboard.json", EMPTY))


def ensure(root):
    for name, value in (("SwarmSlots.json", settings(root)), ("Pinboard.json", notes(root))):
        path = Path(root)/name
        if not path.exists():
            with path.open("x", encoding="utf8") as f:
                json.dump(value, f, indent=2)


def context(data, budget):
    slots = data["slots"]
    if data["perSlot"]:
        return data["perSlot"]
    if budget < 16384:
        raise ValueError("Use a Pi context of at least 16,384 tokens.")
    # Preserve the total budget when possible, leaving headroom for Pi's compaction.
    return max(16384, budget // slots // 256 * 256)
