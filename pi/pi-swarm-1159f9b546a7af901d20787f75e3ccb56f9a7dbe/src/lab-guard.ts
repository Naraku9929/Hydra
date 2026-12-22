// Local Swarm Lab. The controller and member preflight use the same approved briefs.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseBash } from "./guard.ts";
import { inside, landsAt, toolPath } from "./paths.ts";
import type { SwarmPlan } from "./types.ts";

// Checked when Start is selected, even if the approval screen sat open for minutes.
export function checkTaskSource(plan: Pick<SwarmPlan,"id"|"goal">, env=process.env) {
	if (!plan.id.startsWith("tasks-")) return;
	if (/^T01\.\s+tasks\.md\s*$/i.test(plan.goal.trim()))
		throw Error("Only a filename was supplied. Reopen Run tasks to load the contents of Tasks.md.");
	if (env.LAB_TASK_ID!==plan.id) return;
	const path=env.LAB_TASK_FILE;
	if (!path || !lstatSync(path,{throwIfNoEntry:false})?.isFile() || lstatSync(path).size>128000 ||
		createHash("sha256").update(readFileSync(path)).digest("hex")!==env.LAB_TASK_DIGEST)
		throw Error("Tasks.md changed after the preview. Exit Pi and choose Run tasks again for a fresh plan.");
}

export function gitCheck(cwd: string, ...args: string[]): string {
	return execFileSync("git", ["--no-optional-locks", ...args], {
		cwd, encoding:"utf8", timeout:12000, maxBuffer:8*1024*1024, stdio:["ignore","pipe","pipe"]
	}).trimEnd();
}

export function cleanHead(cwd: string): string | undefined {
	try {
		if (gitCheck(cwd,"status","--porcelain","--untracked-files=normal")
			.split("\n").some(s=>s && !/^\?\? (?:.*\/)?__pycache__\/$/.test(s))) return;
		return gitCheck(cwd,"rev-parse","HEAD");
	} catch { return; }
}

const key = (path: string) => path.replaceAll("\\","/").replace(/^\.\//,"").toLowerCase();
const markers = /^(?:<{7}|={7}|>{7}|\|{7})(?:\s|$)/m;
export const message = (err: unknown) =>
	String((err as any)?.stderr || (err as any)?.stdout || (err as Error).message).slice(0,350);

export class Ownership {
	owners = new Map<string,string>();
	strict = new Set<string>();
	tasks = new Map<string,string>();
	taskFiles = new Map<string,string[]>();
	dir: string;
	constructor(plan: SwarmPlan, run: string) {
		this.dir = join(run,"claims");
		mkdirSync(this.dir,{recursive:true});
		for (const m of plan.members.filter(p=>p.role==="worker")) {
			const items = [...m.brief.matchAll(/^(T\d{2})\.\s+(.+)$/gm)];
			const lines = items.length ? items.map(x=>x[2]!) : [m.brief];
			for (const [,id] of items) {
				if (this.tasks.has(id!)) throw Error("Duplicate task "+id);
				this.tasks.set(id!,m.id);
			}
			let all = true;
			for (const [index,line] of lines.entries()) {
				const list = line.match(/\[files?:\s*([^\]]+)\]/i)?.[1];
				const single = line.match(/(?:^|\s)(?:own|edit|in|change|update|modify|touch)\s+(?:only\s+)?["'\x60]?([\w./-]+\.[\w-]+)["'\x60]?\s+only\b/i)
					?? line.match(/\b(?:edit|touch|modify|change|own)\s+only\s+["'\x60]?([\w./-]+\.[\w-]+)/i);
				const files = list?.split(",").map(f=>f.trim()) ?? (single ? [single[1]!] : []);
				const task=items[index]?.[1];
				if (task && files.length) this.taskFiles.set(task,files.map(key));
				if (!files.length) all=false;
				for (const file of files) {
					const k = key(file);
					if (!k || k.startsWith("/") || k.includes(":") || k.split("/").includes("..")) throw Error("Use relative file names: "+file);
					const prior = this.owners.get(k);
					if (prior && prior!==m.id) throw Error(file+" assigned to both @"+prior+" and @"+m.id);
					this.owners.set(k,m.id);
				}
			}
			if (all) this.strict.add(m.id);
		}
		for (const [,id] of plan.goal.matchAll(/^(T\d{2})\.\s+/gm))
			if (!this.tasks.has(id!)) throw Error("No worker owns "+id);
	}
	check(id: string, file: string, claim = true) {
		const k = key(file);
		if (!k || /^(?:\.git|\.pi)(?:\/|$)/.test(k)) throw Error("Reserved path "+file);
		let owner = this.owners.get(k);
		if (!owner && !this.strict.has(id)) {
			const path = join(this.dir,createHash("sha256").update(k).digest("hex")+".json");
			if (claim) {
				try { writeFileSync(path, JSON.stringify({id,file}),{flag:"wx"}); }
				catch (err) { if ((err as NodeJS.ErrnoException).code!=="EEXIST") throw err; }
			}
			if (existsSync(path)) owner=JSON.parse(readFileSync(path,"utf8")).id;
		}
		if (owner!==id) throw Error(file+(owner ? " belongs to @"+owner : " is outside your approved files")+". Coordinate via the board.");
	}
	diff(cwd:string,id:string,range:string[],claim=true) {
		const git = (...args:string[])=>gitCheck(cwd,"diff",...args,...range,"--");
		const files = git("--name-only","--no-renames","-z").split("\0").filter(Boolean);
		if (!files.length) throw Error("No changes to land");
		for (const file of files) this.check(id,file,claim);
		git("--check");
		const added=git("--no-ext-diff","--no-textconv","--unified=0");
		if (/^\+(?:<{7}|={7}|>{7}|\|{7})(?:\s|$)/m.test(added)) throw Error("Unresolved conflict marker in changes");
		return files;
	}
	// This supplements Pi's workspace checks. Shell tools still run with the user's permissions.
	tool(cwd:string,id:string,team:string,tool:string,input:any) {
		const write = (path:string) => {
			const target=landsAt(toolPath(path,cwd));
			const root=landsAt(cwd)!;
			if (!target || !inside(root,target)) throw Error("Use an owned worktree path.");
			this.check(id,relative(root,target));
		};
		if (tool==="write" || tool==="edit") {
			if ([input.content,input.newText,...(Array.isArray(input.edits)?input.edits.map((e:any)=>e.newText):[])]
				.some(v=>typeof v==="string" && markers.test(v))) throw Error("Resolve conflict markers before writing.");
			write(input.path);
			return;
		}
		if (tool!=="bash") return;
		const parts=parseBash(input.command);
		for (const part of parts) {
			const words=part.words.map(w=>w.text);
			while (words.length && (/^[a-zA-Z_]\w*=/.test(words[0]!) || ["env","command","exec","time"].includes(words[0]!))) words.shift();
			const [exe,...args]=words;
			const name=exe?.split(/[\\/]/).pop()?.toLowerCase().replace(/\.exe$/,"");
			for (const w of part.writes) {
				if (w.text==="/dev/null" || /^\d+$/.test(w.text)) continue;
				if (w.dynamic || parts.length>1) throw Error("Use edit or write with an explicit file.");
				write(w.text);
			}
			if (!name) continue;
			if (name!=="git") {
				if (["post_message","read_board","swarm_wait","swarm_finish","ue_mcp"].includes(name))
					throw Error("Use "+name+" directly as a tool, not through bash.");
				if (["bash","sh","eval","pwsh","powershell","cmd"].includes(name))
					throw Error("Run one direct command so file ownership can be checked.");
				if (["rm","mv","cp","tee","touch","truncate","del","move","copy","patch"].includes(name) ||
					(name==="sed" && args.some(a=>a.startsWith("-i"))) ||
					/(\.write_(bytes|text)\(|\.write\(|\.unlink\(|writeFile|Set-Content|Out-File)/i.test(input.command))
					throw Error("Use the owned edit or write tools for file changes.");
				continue;
			}
			const [op,...rest]=args;
			if (["commit","push","rebase","merge","cherry-pick","am","apply"].includes(op!)) {
				if (parts.length!==1 || part.words.some(w=>w.dynamic)) throw Error("Run each Git operation separately. You are already in your worktree. No cd, && or variables. Use git "+op+" alone with literal arguments.");
				if (op==="commit") {
					if (rest.length!==2 || rest[0]!=="-m") throw Error("Stage owned files, then use git commit -m with a message.");
					this.diff(cwd,id,["--cached"]);
				} else if (op==="push") {
					if (rest.join(" ")!==". HEAD:"+team) throw Error("Use git push . HEAD:"+team);
					gitCheck(cwd,"merge-base","--is-ancestor",team,"HEAD");
					this.diff(cwd,id,[team,"HEAD"]);
				} else if (op==="rebase" && rest.length===1 && [team,"--abort","--continue"].includes(rest[0]!)) {
					if (rest[0]==="--continue") this.diff(cwd,id,["--cached"]);
				} else throw Error("Use git rebase "+team+". Report conflicts as BLOCKED.");
			} else if (op==="add") {
				for (const path of rest.filter(a=>a!=="--")) {
					if (path.startsWith("-") || /[*?]/.test(path) || path===".") throw Error("Stage only named owned files.");
					write(path);
				}
			} else if (!/^(?:diff|show|log|status|rev-parse|rev-list|ls-files|ls-tree|merge-base|grep|blame|cat-file|describe|shortlog|help|version)$/.test(op??""))
				throw Error("Use git status, diff, add, commit, rebase or a local fast-forward push. Do not change branches.");
		}
	}
}

