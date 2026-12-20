# Hydra · Swarmstead on Windows

This branch contains the offline tooling and original pixel-art dashboard. It has no model, executables, npm installation, credentials, saved runs, source project or UE documentation snapshot. The pi-swarm source includes its original Apache 2.0 license. Pixelify Sans is bundled under OFL.txt.

Set UE_SWARM_HOME to the directory of your existing lab with cuda/llama-server.exe, SmolSwarm-9B-Q4_K_M.gguf, pi/node_modules and the pinned pi-swarm extension under pi. Start with Lab.cmd probe or Run swarm test.cmd. The optional source quizzes require an appropriate local Swarmstead/UE59-Documentation.html and engine tree. Use environment overrides for private paths and keep those out of commits.

The kit uses your existing Python 3.11+, Git for Windows, Node 22.19+, Pi 1.10.0, the pinned pi-swarm package and local llama.cpp b13494 installation. No pip packages or downloads are needed. Close other lab sessions before starting. Keep the model, archives, CUDA files and installed npm dependencies where they are.

## Your own tasks

1. Double-click **Edit Tasks.cmd** to open the lab's private `Tasks.md` in Notepad. Save your prompt below the comment. Alternatively leave the template alone and **Run Tasks.cmd** will ask for a one-off prompt.
2. Use plain text for one job. For a checklist, add shared context and one item per line. Bullets, numbered lists, and Markdown checkboxes work. Indent continuation lines. For example

   ```markdown
   Build a command-line calculator in Python using the standard library.
   - [ ] Add integer addition and subtraction to calc.py.
   - [ ] Write unit tests for negative numbers.
   - [ ] Document usage in README.md.
   ```

3. Double-click **Run Tasks.cmd** (or run `Lab.cmd tasks`). Check the proposed assignments, then type `TOOLS` only if you trust the tasks to run with your Windows permissions. The launcher opens Pi with MCP off. In Pi, review the plan, edit a brief if needed, then select **Start** or press Escape to cancel. Keep the T01, T02 etc. prefixes when editing so the dashboard can match updates. Swarmstead opens after the swarm starts. Use `/swarm stop` in Pi to halt it.
4. The work starts from committed files in the separate `pi-playground` repository. Inspect the local team branch `swarm/<run-id>/main` and its tests before choosing whether to merge. The launcher never automatically merges. Tick completed items yourself with `- [x]` to skip them on later runs. It leaves your source list unchanged.

The plan is generated locally using keyword rules for testing, documentation, UI, performance and general development. Related items share a worker. Pi adds the coordinator and monitor. The verifier has a read-only checkout. Keep batches below 30 items and 6,000 active characters. The task file is Git-ignored. Run folders and saved reports can contain task text and agent messages, so keep secrets out of prompts.

The live checklist uses the approved worker briefs. Select an owner to filter activity. **Landed** means a worker reported a full commit ID. **Verified** requires all task landings, a verifier PASS matching the final team commit and a successful run. These are board reports, not independent code audits. Missing evidence stays unconfirmed. A blocked row includes the reason when reported. The progress bar counts verified items.

## Self-improvement

Run **Self Improve.cmd** in the updated lab folder. Use **Self Improve.cmd --check** in Command Prompt to preview the next issue offline without launching the model. This replaces the separate self-review kit. It does not read your normal Tasks.md.

The first backlog is limited to interpreting task lists in Swarmstead/tasks.py. The launcher runs the examples in improve_checks.py, picks the first failing case, and keeps previously passing cases in the acceptance tests. It exits if all checks pass. Add a focused ParserChecks method with a plain English docstring and an assertion to extend this backlog. Run again after an accepted change to tackle the next failing case.

1. Type TOOLS to start a fresh, source-only Git snapshot with one builder, one read-only verifier, and the existing coordinator and monitor. Keep worktrees enabled and review the plan in Pi. The extension has a 30-minute time limit for these runs. Only use trusted tasks because shell commands run as your Windows account.
2. When finished, quit Pi. See snapshots/improve-.../review.txt for the outcome. A stopped or early run, missing or stale sign-off, unexpected path, changed main checkout, merge conflict or invalid Python prevents patch export.
3. Read the entire candidate.patch before typing TEST. This executes proposed code with your permissions in a clean test copy. Check for unrelated behaviour and changes that simply hard-code the examples. There is no Windows sandbox.
4. Type APPLY only to install the tested change and commit it on the local improvement branch. Enter without the word cancels each step. No automatic push, merge to main or repeating background run occurs. A cancelled proposal stays in the snapshot for manual inspection.

## Evidence and recovery

A landing report must come from the task owner and include a full Git commit ID. In a task run, every row needs an owner and a landing. A final verifier result must match the team tip. An unscoped verifier BLOCKED invalidates the sign-off and flags all rows. The dashboard counts reported landings separately from verified work. The progress bar reflects verification. For ordinary swarms these are board reports. The self-improvement launcher separately checks the Git references, candidate files and tests.

Use /swarm board and /swarm status to inspect a stalled team. Ask the owner of an unlanded commit to rebase, test, and fast-forward the local team branch, then post LANDED with the full SHA and task ID. Keep your own main checkout unchanged. Ask the verifier to check the latest team tip in its own checkout and post a result to the coordinator. After a refused finish, look for missing evidence and assign one repair. Never provide a placeholder blocker to finish. Use /swarm stop if the run cannot recover. A stopped run is preserved for inspection.

## Starting the lab

- Double-click **Repair installation.cmd** for offline verification. This checks four original SHA-256 digests, installed paths and versions. It cannot fetch or repair missing files. Restore them from your trusted original media.
- **Run swarm test.cmd** runs a self-contained timing question. It needs neither the editor nor the game. **Pi - no tools.cmd** starts a chat with built-in tools, MCP, extension discovery and session saving disabled.
- **Open Pi Swarm.cmd** needs explicit TOOLS confirmation. It prepares a separate Git repository under pi-playground and does not run agents in the toolkit repository. Try `/swarm plan .pi/example.json` and inspect the plan before approval. It proposes a tiny Python task. Use `/swarm stop` to stop a stuck run. Inspect the team branch and tests before merging yourself.
- `Lab.cmd probe` checks command registration without starting the model or swarm. `Lab.cmd check` reads the configured project and queries loopback MCP discovery. Review reads only the configured C++ excerpt. The unreal mode needs RUN confirmation. Only `Lab.cmd pi-mcp` requests both TOOLS and MCP confirmation for coordinator access. Workers launch with MCP disabled.
- Open the saved Live.html directly in Edge. Keep the whole run directory together. The feed holds 32 events per chunk. Sealed chunks support replay, the last 1,000 rows are filterable and up to 250 are visible. Click a portrait or walking character to filter. A stopped or blocked run never gets a success label.

## Local settings

Edit lab.json or override its values in the launching environment. Paths resolve relative to the lab directory, except reviewSource which resolves from the configured project directory. The home setting points to installed assets. Run outputs and profiles stay with the scripts.

| Setting | Environment override |
| --- | --- |
| home | UE_SWARM_HOME |
| project | UE_SWARM_PROJECT |
| reviewSource | UE_SWARM_REVIEW_SOURCE |
| engine | UE_SWARM_ENGINE |
| books | UE_BOOKS |
| engineVersion | UE_SWARM_VERSION |
| changelist | UE_SWARM_CHANGELIST |
| mcpPort | UE_SWARM_MCP_PORT |
| testPrefix | UE_SWARM_TEST_PREFIX |
| piContext | UE_SWARM_PI_CONTEXT |
| benchmarkContext | UE_SWARM_BENCH_CONTEXT |

Use SWARM_NO_OPEN=1 to suppress browser launch or SWARM_NO_DASHBOARD=1 for plain timing or review. SWARM_NO_PAUSE=1 suppresses the batch pause for scripted checks. The source-based quiz checks the configured engine version and changelist. Revalidate anchors and keys before changing them. Optional historic PDF background now uses local UTF-8 page exports named like Guide.pdf.p12.txt in the books folder. The runner reports omissions. It never installs a PDF reader or writes to the books folder.

## Coordination

### Choosing slots

Double-click **Swarm Control.cmd** or run **Lab.cmd control**. This opens a local editor using Windows Python's bundled Tk. Set the number of slots and the context per slot, then select Auto or a slot number beside each portrait. Save slots and start a new Pi session. The launcher keeps the current run's settings fixed.

- The default uses one 32,768-token slot. The two-slot preset reserves slot 1 for Rowan and Alder and leaves slot 2 for Auto. At the default budget that gives 16,384 tokens each. Prefer the single slot for longer tasks.
- Untick a slot under Open to Auto to reserve it for named agents. Keep at least one slot open for unassigned members. Several characters can share a slot and may queue for it. A reservation can sit idle. For more flexible scheduling leave all slots open and all agents on Auto.
- The portraits describe possible roles. The task plan determines who participates. For a custom member, type e.g. @builder=2, @qa=1 in the overrides field. An ID wins over a portrait. The live cards show eligible slots. They do not measure current occupancy.
- Auto context splits piContext across the selected slots, with a 16,384-token minimum each. Three or more slots or larger manual contexts can exceed the default budget. If startup fails or inference slows, lower the count or context. The Pi launcher checks the server capacity, sets the profile context per slot and writes maxActiveTurns to match the number of slots in the working folder's .pi/swarm.json. The limit applies across the team and cannot guarantee fair scheduling within a shared slot. Benchmarks retain two independent slots and chat retains one.

### Pinboard

Open **Swarm Control.cmd**, select **Pinboard**, choose Everyone, a character or an @member-id, enter a note and click Save pin. Select a note to edit or remove it. Use Reload to pick up edits from another window. A live dashboard can also append a note in browsers that offer a local file picker. Choose the lab's Pinboard.json. Older dashboards keep their original layout.

Save up to 12 short notes, 500 characters per note and 2,400 total. Each participating Pi agent receives applicable notes with its next model request. Pins do not wake parked agents, interrupt an ongoing request or grant tool access. Put actionable work in Tasks.md. Notes apply to future sessions including self-improvement until removed. Everyone with access to reports can see all pins in local run history. Keep secrets out.

The editor creates two private Git-ignored UTF-8 files in the lab root. SwarmSlots.json stores slots, perSlot (0 means Auto), auto (a list of slot numbers starting at 1) and assignments (a mapping from character or @id to slot). Pinboard.json contains the format and pins. Avoid hand edits while saving in the editor. An invalid configuration blocks launch. During a run, a malformed board causes Pi to skip the notes until repaired.

### Handoffs

Runtime prompts use PI_SWARM_MD. The launcher refreshes the workspace policy and .pi/example.json from the lab on each tools launch. Edit the lab templates to customise.

Each worker claims a narrow scope, rebases, tests, fast-forwards the local team branch and checks ancestry. Only a proven LANDED post wakes the verifier for the new SHA. A failed retry becomes BLOCKED for the coordinator. A verifier reports defects as messages and sends a result to the coordinator only after running checks at the current tip. Only explicit recipients or mentions wake members. The all-parked nudge and triage remain enabled. The overlay guides the model and cannot guarantee compliance. If a push fails, check the command error and Git Bash availability. Never force-push a team branch.

## Trust boundary

Model requests use a random loopback port and an ephemeral key. The generated profile has one provider and stores an environment reference. Node startup limits ordinary TCP connections to configured loopback ports and permits local named pipes. Pi startup network checks are off. No telemetry service is configured. Shell tools, native programs, editor plugins, account actions and manually invoked commands can still access files or networks with your Windows rights. Use trusted plans and an OS-level network restriction or disconnected account if isolation is required. Keep auth, run folders, worktrees, snapshots and logs private. Text may include excerpts or credentials. Local reports are untrusted output.

Run `python -m unittest discover -s tests -v` and `node --experimental-strip-types tests/overlay.mjs` from the lab. The latter loads the installed extension's policy and prompt parser directly.

Run **node --experimental-strip-types tests/slots.mjs** to check routing and live note delivery without starting the model.
