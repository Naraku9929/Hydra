"""Turn private Markdown into a saved pi-swarm plan. No model or shell parsing."""
import re
import secrets

ITEM = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+(.+)$")
BOX = re.compile(r"^\[([ xX])\](?:\s+|$)(.*)$")
ROLE = [
    ("qa", r"^(?:add|write|run|create|implement|update|cover|build)?\s*(?:the |a |new )?(?:unit |automated |integration |regression )?tests?\b|\btest_\w+\.py\b"),
    ("docs", r"\b(?:document|documentation|readme(?:\.md)?|user guide)\b"),
    ("ui", r"\b(?:ui|gui|dashboard|front[- ]?end|interface|layout|stylesheets?)\b"),
    ("perf", r"\b(?:benchmark|profiling|profile|optimise|optimize)\b"),
]


def private_file(root):
    path = root / "Tasks.md"
    if path.resolve() != path or path.is_symlink():
        raise ValueError("Tasks.md must be a regular file in the lab.")
    if not path.exists():
        with path.open("xb") as out:
            out.write((root / "Tasks.example.md").read_bytes())
    return path


def parse(source, *, ends=None, allow_done=False):
    """Before a list, prose is shared context. Indented lines continue an item."""
    if len(source) > 32000:
        raise ValueError("Split Tasks.md into smaller batches (32,000 characters each).")
    source = re.sub(r"<!--.*?-->", lambda m: "\n" * m[0].count("\n"), source.lstrip("\ufeff"), flags=re.S)
    if "<!--" in source or re.search(r"[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f-\x9f]", source):
        raise ValueError("Check Tasks.md for an unfinished comment or control characters.")
    context, items = [], []
    current = None
    seen_list = False
    skip_indent = None
    for lineno, line in enumerate(source.splitlines(), 1):
        line = line.rstrip()
        if not line:
            continue
        indent = len(line.expandtabs(4)) - len(line.lstrip().expandtabs(4))
        if skip_indent is not None:
            if indent > skip_indent:
                continue
            skip_indent = None
        match = ITEM.match(line)
        text = (match[1] if match else line).strip()
        box = BOX.match(text)
        if match or box:
            seen_list = True
            current = None
            if box and box[1].lower() == "x":
                skip_indent = indent
                continue
            text = box[2].strip() if box else text
            if not text:
                raise ValueError("Fill in or remove the empty checkbox in Tasks.md.")
            current = [text]
            items.append(current)
            if ends is not None:
                ends.append(lineno)
        elif seen_list and line[0].isspace():
            if current is not None:
                current.append(text)
                if ends is not None:
                    ends[-1] = lineno
        else:
            context.append(text)
    if not seen_list and any(not re.match(r"^#{1,6}(?:\s|$)", s) for s in context):
        items, context = [context], []
    if seen_list and not items and not allow_done:
        raise ValueError("All items are checked. Add an open task in Tasks.md.")
    if len(items) > 30 or sum(map(len, context)) + sum(len(s) for item in items for s in item) > 6000:
        raise ValueError("Split the work into batches of up to 30 tasks and 6,000 characters.")
    return " ".join(context), [" ".join(parts) for parts in items]


def make_plan(source):
    context, items = parse(source)
    if not items:
        raise ValueError("Enter a prompt or edit Tasks.md first.")
    if len(items) == 1 and file_reference(items[0]):
        raise ValueError("Tasks.md contains only a filename. Add a task description and save the file.")
    grouped = {}
    lines = []
    for n, text in enumerate(items, 1):
        # File declarations belong in the approved brief, outside the role classifier.
        description = re.sub(r"\[files?:\s*[^\]]+\]", "", text.split(" [Post-it] ")[0], flags=re.I).strip()
        owner = next((key for key, pattern in ROLE if re.search(pattern, description, re.I)), "builder")
        line = f"T{n:02d}. {text}"
        grouped.setdefault(owner, []).append(line)
        lines.append(line)
    goal = "\n".join(filter(None, [context, *lines]))
    members = []
    for owner, work in grouped.items():
        brief = "\n".join(work) + (
            "\nOwn only the items above. Coordinate shared files before edits. "
            "On the board post START with task IDs. After testing and landing, "
            "post LANDED <full SHA> <task IDs> <evidence> to coordinator and verifier. "
            "If stuck, post BLOCKED <task IDs> <reason> to coordinator.")
        members.append(dict(id=owner, role="worker", workspace="worktree", brief=brief))
    members.append(dict(id="verifier", role="verifier", workspace="readonly",
                        brief="Check every numbered item against the landed team tip. "
                              "Send defects with task IDs to owners and coordinator. "
                              "Only when all items pass, send PASS <full HEAD SHA> and evidence as a result."))
    return dict(id="tasks-" + secrets.token_hex(5), goal=goal, members=members)


def file_reference(text):
    name = text.strip().removeprefix("@").strip("\"'").replace("\\", "/").casefold()
    return name in ("tasks.md", "./tasks.md")


def read_tasks(root):
    path = private_file(root)
    if path.stat().st_size > 128000:
        raise ValueError("Tasks.md is too large. Split it into smaller batches.")
    return path.read_bytes()


def prepare_run(root):
    saved = read_tasks(root)
    source = saved.decode("utf-8-sig")
    origin = "Tasks.md"
    if not parse(source)[1]:
        prompt = input("No tasks yet. Save Tasks.md and press Enter to reload, or type a one-off instruction: ").strip()
        saved = read_tasks(root)
        source = saved.decode("utf-8-sig")
        filename = prompt.strip("\"'").replace("\\", "/").casefold()
        if prompt and not file_reference(prompt) and filename != (root/"Tasks.md").as_posix().casefold():
            source, origin = prompt, "one-off instruction"
        elif not parse(source)[1]:
            raise ValueError("Tasks.md is still empty. Use Run.cmd option 2 to add tasks, then option 1 to run them.")
    plan = make_plan(source)
    count = len(parse(source)[1])
    workers = len(plan["members"]) - 1
    print(f"\nSource: {origin} | Open tasks: {count} | Workers: {workers} | Verifier: 1")
    print("Proposed assignments for pi-playground")
    for member in plan["members"]:
        print("\n@" + member["id"], member["brief"].split("\nOwn only")[0], sep="\n")
    print("\nReview the full goal and briefs in Pi before choosing Start.")
    return plan, saved


def prepare(root):
    return prepare_run(root)[0]
