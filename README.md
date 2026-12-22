# Hydra · Swarmstead on Windows

This branch contains the offline tooling and original pixel-art dashboard. It has no model, executables, npm installation, credentials, saved runs, source project or UE documentation snapshot. The pi-swarm source includes its original Apache 2.0 license. Pixelify Sans is bundled under OFL.txt.

Set UE_SWARM_HOME to the directory of your existing lab with cuda/llama-server.exe, SmolSwarm-9B-Q4_K_M.gguf, pi/node_modules and the pinned pi-swarm extension under pi. Update the pinned extension source in that installation alongside the launcher so the workers use the same version. Start with `Run.cmd probe` or `Run.cmd test`. The optional source quizzes require an appropriate local Swarmstead/UE59-Documentation.html and engine tree. Use environment overrides for private paths and keep those out of commits.

Double-click **Run.cmd** in the lab root. Choose a number and press Enter. Choose **0** to exit. The menu returns after each action. You can also run a single command such as `Run.cmd tasks` or `Run.cmd control` from the lab folder.

Individual shortcuts are in **Launchers** under **Swarm**, **Unreal**, **Benchmarks** and **Maintenance**. If you used the old Lab.cmd command line, use Run.cmd with the same arguments.

The kit uses your existing Python 3.11+, Git for Windows, Node 22.19+, Pi 1.10.0, the pinned pi-swarm package and local llama.cpp b13494 installation. No pip packages or downloads are needed. Close other lab sessions before starting. Keep the model, archives, CUDA files and installed npm dependencies where they are.

## Your own tasks

1. Choose **Edit tasks** to open the lab's private `Tasks.md` in Notepad. Save your prompt below the comment. If **Run tasks** is already asking for a one-off instruction, save the file and press Enter to reload it. Typing `Tasks.md` at that prompt also reloads the file. If you edit the file after the assignment preview, start **Run tasks** again to review the new version.
2. Use plain text for one job. For a checklist, add shared context and one item per line. Bullets, numbered lists, and Markdown checkboxes work. Indent continuation lines. For example

   ```markdown
   Build a command-line calculator in Python using the standard library.
   - [ ] Add integer addition and subtraction to calc.py.
   - [ ] Write unit tests for negative numbers.
   - [ ] Document usage in README.md.
   ```

3. Choose **Run tasks** (or run `Run.cmd tasks`). Check the proposed assignments, then type `TOOLS` only if you trust the tasks to run with your Windows permissions. Unreal tasks also ask for `MCP` first. In Pi, review the plan, edit a brief if needed, then select **Start** or press Escape to cancel. Keep the T01, T02 etc. prefixes when editing so the dashboard can match updates. Swarmstead opens after the swarm starts. Use `/swarm stop` in Pi to halt it.
4. The work starts from committed files in the separate `pi-playground` repository. Inspect the local team branch `swarm/<run-id>/main` and its tests before choosing whether to merge. The launcher never automatically merges. Tick completed items yourself with `- [x]` to skip them on later runs. It leaves your source list unchanged.

The plan is generated locally using keyword rules for testing, documentation, UI, performance and general development. Related items share a worker. Pi adds the coordinator and monitor. The verifier has a read-only checkout. Keep batches below 30 items and 6,000 active characters. The task file is Git-ignored. Run folders and saved reports can contain task text and agent messages, so keep secrets out of prompts.

The live task pinboard uses the approved worker briefs. Select an owner to filter activity. **Landed** means a worker reported a full commit ID. **Verified** requires all task landings, a verifier PASS matching the final team commit and a successful run. Missing evidence stays unconfirmed. A blocked card includes the reason when reported. The progress bar counts verified items.

## Self-improvement

Choose **Self Improve** from the menu. Use **Preview self-improvement** to preview the next issue offline without launching the model. This replaces the separate self-review kit. It does not read your normal Tasks.md.

The first backlog is limited to interpreting task lists in Swarmstead/tasks.py. The launcher runs the examples in improve_checks.py, picks the first failing case, and keeps previously passing cases in the acceptance tests. It exits if all checks pass. Add a focused ParserChecks method with a plain English docstring and an assertion to extend this backlog. Run again after an accepted change to tackle the next failing case.

1. Type TOOLS to start a fresh, source-only Git snapshot with one builder, one read-only verifier, and the existing coordinator and monitor. Keep worktrees enabled and review the plan in Pi. The extension has a 30-minute time limit for these runs. Only use trusted tasks because shell commands run as your Windows account.
2. When finished, quit Pi. See snapshots/improve-.../review.txt for the outcome. A stopped or early run, missing or stale sign-off, unexpected path, changed main checkout, merge conflict or invalid Python prevents patch export.
3. Read the entire candidate.patch before typing TEST. This executes proposed code with your permissions in a clean test copy. Check for unrelated behaviour and changes that simply hard-code the examples. There is no Windows sandbox.
4. Type APPLY only to install the tested change and commit it on the local improvement branch. Enter without the word cancels each step. No automatic push, merge to main or repeating background run occurs. A cancelled proposal stays in the snapshot for manual inspection.

## Evidence and recovery

### Guarded Pi runs

New Git-based Pi swarms launched through Run.cmd use separate worker worktrees and one read-only verifier. The manual merge step stays in place. Existing sessions need a fresh launch to pick up controller changes.

For strict file ownership put a list on **each** task, for example `- [ ] [files: src/calc.py, src/helpers.py] Add subtraction`. Simple instructions such as `Edit only src/calc.py` and `Fix calculations in src/calc.py only` also reserve the file. Duplicate assignments stop the plan. If a worker has open-ended tasks, it may claim files that have no owner. The first claim persists through that run. Check the approved briefs before starting. The controls cover Pi edits, common shell writes, staging, commits and handoffs. Shell commands and tests still run as your Windows account. These checks cannot isolate arbitrary programs.

Workers stage named paths and run commit, rebase and push separately. The controller checks the worker's clean HEAD, its ancestry on the local team branch, the task IDs and the files changed in each batch of commits. It rejects merge commits, whitespace errors and unresolved conflict markers. Resolve ownership conflicts in the plan. Preserve conflicted worktrees for inspection.

When another agent is waiting, a worker yields between tools after 12 calls or two minutes and rejoins the back of the queue. A repeated failure, four consecutive errors, a recurring tool cycle or five minutes without yielding can pause a session. Look for **Paused by watchdog** and the BLOCKED post. A directed repair from the coordinator resumes the session. Manual Nudge or Kill & re-brief also releases the pause.

During a guarded swarm, Pi stops shell commands after 60 seconds, searches after 20 seconds and recognised builds or test runs after four minutes. Shorter requested limits still apply. The watchdog also checks active tools, allowing three minutes for a multi-step Unreal action. Workers are checked on the monitor tick. If an editor action times out, inspect the result before trying again.

Keep searches inside your worktree or scratch folder. Common shell searches and Pi search tools reject outside paths. This guard helps prevent accidental disk scans. It does not sandbox arbitrary code.

The verifier runs checks as separate shell calls on a clean team tip. Recognised checks include Python unittest, pytest, the parser checks, Node test scripts and common project test runners. A requested unittest suite must report at least one test and OK. Requested Node test scripts under tests/ must also succeed. For explicitly static or documentation-only reviews requesting a Git check, use `git diff --check <full-base-SHA> HEAD`. A board claim alone is insufficient. A new tip, failed check or blocker invalidates approval. The verifier must still inspect test coverage and report anything it could not exercise.

Run `node --experimental-transform-types tests/lab-guards.mjs` to exercise the controller with disposable Git worktrees and simulated agent events.

On guarded Git task runs, the pinboard reads the controller's `progress.json` for confirmed landings. Each task needs its owner's full commit ID on the team branch. When a task names files, change at least one of those files in the checkpoint commit. A staged file or a private commit stays outstanding. Final verification requires successful checks and a verifier result for the current team tip. Older runs without Git progress data use board reports.

### Coordinator recovery

The coordinator watchdog works even when no one is queued. It intercepts shell imitations of swarm commands, stops a third identical tool call within eight calls and detects short cycles. Three consecutive errors, twelve tool-using replies or five minutes without yielding end the turn at a tool boundary. It leaves queued user input intact.

With `keepGoing` enabled, an idle guarded team gets a repair directed to the first outstanding task owner. The controller checks staged work, private commits and team history. After all landings it wakes the verifier, then the coordinator for completion. It never commits or resets files for a worker. After two unsuccessful attempts at the same checkpoint, automatic reminders pause. Inspect the board and send a Post-it with Resume or use `/swarm triage`. This keeps unfinished worktrees available for repair.

Use /swarm board and /swarm status to inspect a stalled team. Ask the owner of an unlanded commit to rebase, test, and fast-forward the local team branch, then post LANDED with the full SHA and task ID. Keep your own main checkout unchanged. Ask the verifier to check the latest team tip in its own checkout and post a result to the coordinator. After a refused finish, look for missing evidence and assign one repair. Never provide a placeholder blocker to finish. Use /swarm stop if the run cannot recover. A stopped run is preserved for inspection.

## Starting the lab

- Choose **Verify installation** for offline verification. This checks four original SHA-256 digests, installed paths and versions. It cannot fetch or repair missing files. Restore them from your trusted original media.
- **Run swarm test** runs a self-contained timing question. It needs neither the editor nor the game. **Chat without tools** starts a chat with built-in tools, MCP, extension discovery and session saving disabled.
- **Open Pi Swarm** needs explicit TOOLS confirmation. It prepares a separate Git repository under pi-playground and does not run agents in the toolkit repository. Try `/swarm plan .pi/example.json` and inspect the plan before approval. It proposes a tiny Python task. Use `/swarm stop` to stop a stuck run. Inspect the team branch and tests before merging yourself.
- `Run.cmd probe` checks command registration without starting the model or swarm. `Run.cmd check` shows the configured review project and the live MCP project's path. Review reads only the configured C++ excerpt. The unreal mode needs RUN confirmation. `Run.cmd pi-mcp` enables generic MCP for the coordinator only.

### Live UE 5.9 tasks

To opt in, put `<!-- UE-MCP: D:/Projects/Example/Example.uproject -->` on the first line of Tasks.md using the intended project's absolute path. Save your changes in the editor, enable Unreal MCP and run option 1. Check the live path before typing `MCP`, then `TOOLS`. Without the marker, tasks use the local tools only.

The approved plan exposes `ue_mcp` to members. Only the builder gets editor writes. Other workers and the verifier can inspect tools and call operations marked read-only by Unreal. Generic MCP stays disabled. The tool checks the project and editor instance when opening its session. Restart the run after an editor restart. This access can change the live project outside Git. Task folder limits are instructions for the builder. Back up valuable work before running.

### Creating and checking Unreal assets

Use a dedicated project folder. A sample private task header follows.

```markdown
<!-- UE-MCP: D:/Projects/Example/Example.uproject -->
<!-- UE-ASSETS: /Game/Demo L_Demo:World BP_Mode:Blueprint SM_Table:StaticMesh -->
<!-- BLENDER: 127.0.0.1:55558 -->
```

The second line lists required Unreal packages. The optional third line enables the local Blender add-on with newline-delimited JSON commands on port 55558. Check both editor targets at the MCP prompt. Leave Blender in Object mode. If it is offline, existing imported assets still work. A missing required mesh still blocks sign-off.

Use `ue_mcp` with these arguments in the approved task. Use bare asset names without extensions.

* Start with `{"action":"project"}` to see the connected project, current level and required asset references. Each entry reports its saved state or an issue. Reuse existing assets. `list` searches toolsets. The verifier still needs a successful `audit` on the final commit.
* `{"action":"asset","name":"L_Demo","args":{"kind":"level"}}` creates a saved map. Save existing work first.
* `{"action":"asset","name":"BP_Mode","args":{"kind":"blueprint","parent":"GameModeBase"}}` creates, compiles and saves a Blueprint. Use the native Blueprint tools to add gameplay. Repeat the asset action to compile and save the updated graph.
* Use `"parent":"UserWidget"` to create and compile a native UMG widget. Add controls through `UMGEditor.WidgetBlueprintEditorSubsystem` and include `WBP_Table:WidgetBlueprint` in the required packages for a task using that widget name.
* `{"action":"asset","name":"SM_Table","args":{"kind":"table","color":"18564C"}}` builds a mesh and materials in a temporary Blender scene, exports binary FBX and imports it into Unreal. Other recipes include card, chip, die and actor (a simple rigged robot with a wave animation). The material recipe uses the native Unreal material factory.
* `{"action":"stage","name":"L_Demo","args":{"gameMode":"BP_Mode","mesh":"SM_Table"}}` places the mesh and directional light and assigns the map GameMode in an empty saved level.
* `{"action":"audit"}` inspects required files, Unreal package signatures, editor classes and dirty state. The verifier must perform this check at the final team commit and run gameplay checks separately. Package validity alone cannot establish playability.

The editor adapter rejects raw filesystem, shell and arbitrary Python tool calls. The fixed import and staging routines use editor Python internally. These controls do not sandbox local worker processes. Only approve trusted tasks. The lab leaves pre-existing invalid files untouched. Use a fresh folder if a failed task already placed text in Content.

For Skyhop, open `/Game/Skyhop/L_Skyhop` and press Play after the builder has saved it. The lab's Git branch holds the manifest and checks. Unreal stores the game assets in the open project.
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

Choose **Swarm Control and pinboard** or run **Run.cmd control**. This opens a local editor using Windows Python's bundled Tk. Set the number of slots and the context per slot, then select Auto or a slot number beside each portrait. Save slots and start a new Pi session. The launcher keeps the current run's settings fixed.

- The default uses one 32,768-token slot. The two-slot preset reserves slot 1 for Rowan and Alder and leaves slot 2 for Auto. It selects 32K per slot for 65,536 tokens total. Pi sessions above 32K total use an 8-bit KV cache to limit GPU memory use. Restart Pi to apply slot changes.
- At 24K per slot or more, Pi reserves at least 8,192 tokens for compaction. Long command outputs retain their beginning and end with a visible omission notice. For larger requests the launcher checks the rendered prompt with the local tokenizer and shortens tool replies when needed. Use targeted reads to inspect omitted lines.
- Untick a slot under Open to Auto to reserve it for named agents. Keep at least one slot open for unassigned members. Several characters can share a slot and may queue for it. A reservation can sit idle. For more flexible scheduling leave all slots open and all agents on Auto.
- The portraits describe possible roles. The task plan determines who participates. For a custom member, type e.g. @builder=2, @qa=1 in the overrides field. An ID wins over a portrait. The live cards show eligible slots. Use **Single slot** and **Save slots** to restore the default.
- The Pinboard shows sampled server activity. Hover over each slot to see eligible agents. **Busy** means the server was processing a request when sampled. **Idle** means available and **Unused** means no current team member can use it. **Unknown** indicates missing server data. Short requests may finish between samples. The dashboard receives only the activity flags from this check.
- Auto context splits piContext across the selected slots, with a 16,384-token minimum each. Three or more slots or larger manual contexts can exceed the default budget. If startup fails or inference slows, lower the count or context. The Pi launcher checks the server capacity, sets the profile context per slot and writes maxActiveTurns to match the number of slots in the working folder's .pi/swarm.json. The limit applies across the team and cannot guarantee fair scheduling within a shared slot. Benchmarks retain two independent slots and chat retains one.

### Task pinboard

Choose **23 Open task pinboard** in Run.cmd or run `Run.cmd board` to plan without starting the model. Leave the console open while editing. Press Enter there when finished. Choose **1 Run tasks** to review and launch the plan. The live dashboard opens the same board with worker updates.

- **+ Add task** appends an unchecked item to Tasks.md. During a run it appears under **Next run**. The active plan and verification count stay fixed. Tick finished work in Tasks.md before launching again.
- **+ Post-it** on a planned task saves a note in its brief in Tasks.md. On an active task, it posts a message addressed to the assigned worker for this run. The team can see it. Tick **Resume this worker** to release a watchdog pause when sending specific guidance. A posted note confirms delivery to the board. The worker may still be busy.
- Expand **Full brief** for the complete instructions or **Earlier notes** for older updates. Yellow notes come from you, blue notes show activity, peach flags problems and green marks verification.
- **+ Shared note** saves a persistent pin for everyone or a selected agent. To edit or remove pins, open **Swarm Control and pinboard** and select **Pinboard**. Reload before editing changes from another window.

The launcher serves the editable board on this PC while it is open. Saved Live.html pages replay the run offline. Older dashboards keep their original layout.

Save up to 12 shared pins, 500 characters per pin and 2,400 total. Each participating Pi agent receives applicable shared pins with its next model request. Shared pins do not wake parked agents, interrupt an ongoing request or grant tool access. They apply to future sessions including self-improvement until removed. Everyone with access to reports can see all pins in local run history. Keep secrets out.

The editor creates two private Git-ignored UTF-8 files in the lab root. SwarmSlots.json stores slots, perSlot (0 means Auto), auto (a list of slot numbers starting at 1) and assignments (a mapping from character or @id to slot). Pinboard.json contains the format and pins. Avoid hand edits while saving in the editor. An invalid configuration blocks launch. During a run, a malformed board causes Pi to skip the notes until repaired.

### Handoffs

Runtime prompts use PI_SWARM_MD. The launcher refreshes the workspace policy and .pi/example.json from the lab on each tools launch. Edit the lab templates to customise.

Each worker claims a narrow scope, rebases, tests, fast-forwards the local team branch and checks ancestry. Only a proven LANDED post wakes the verifier for the new SHA. A failed retry becomes BLOCKED for the coordinator. A verifier reports defects as messages and sends a result to the coordinator only after running checks at the current tip. Only explicit recipients or mentions wake members. The all-parked nudge and triage remain enabled. The overlay guides the model and cannot guarantee compliance. If a push fails, check the command error and Git Bash availability. Never force-push a team branch.

## Trust boundary

Model requests use a random loopback port and an ephemeral key. The generated profile has one provider and stores an environment reference. Node startup limits ordinary TCP connections to configured loopback ports and permits local named pipes. Pi startup network checks are off. No telemetry service is configured. Shell tools, native programs, editor plugins, account actions and manually invoked commands can still access files or networks with your Windows rights. Use trusted plans and an OS-level network restriction or disconnected account if isolation is required. Keep auth, run folders, worktrees, snapshots and logs private. Text may include excerpts or credentials. Local reports are untrusted output.

Run `python -m unittest discover -s tests -v` and `node --experimental-strip-types tests/overlay.mjs` from the lab. The latter loads the installed extension's policy and prompt parser directly.

Run **node --experimental-strip-types tests/slots.mjs** to check routing and live note delivery without starting the model.
