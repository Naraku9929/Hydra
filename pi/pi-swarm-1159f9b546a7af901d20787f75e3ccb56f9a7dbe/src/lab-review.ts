import type { SwarmPlan } from "./types.ts";
import type { RpcEvent } from "./controller/rpc.ts";
import { cleanHead, gitCheck, Ownership } from "./lab-guard.ts";

const full = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const status = /^(?:@[\w-]+[,:]?\s+)*(START|LANDED|BLOCKED|PASS)\b[\s:,-]*#?(\S*)/i;

// Credit only standalone checks observed over the verifier RPC, never board prose or a later git status.
export function checkName(command:string): string | undefined {
	const c=command.trim();
	if (/[;&|\x60$<>\r\n]/.test(c) || /(?:^|\s)(?:--help|-h|--version|--collect-only)(?:\s|$)/.test(c)) return;
	const py=c.replace(/^python(?:3(?:\.11)?|\.exe)?\s+(?:-B\s+)?/i,"");
	if (py!==c) {
		if (/^-m unittest(?:\s|$)/.test(py)) return "unittest";
		if (/^-m pytest(?:\s|$)/.test(py)) return "pytest";
		if (/^-c\s+["']assert\s/.test(py)) return "assert";
		if (/^[\w./-]*(?:test|check)[\w.-]*\.py(?:\s|$)/i.test(py)) return py.split(/\s/)[0];
	}
	if (/^pytest(?:\s|$)/.test(c)) return "pytest";
	if (/^node --test(?:\s|$)/.test(c)) return "node --test";
	const node=c.match(/^node (?:--experimental-strip-types )?((?:\.\/)?(?:tests?\/|[\w./-]*test)[\w./-]+\.[cm]?[jt]s)(?:\s|$)/);
	if (node) return node[1]!.replace(/^\.\//,"");
	if (/^(?:npm test|cargo test|go test|ctest|dotnet test|make test)(?:\s|$)/.test(c)) return c.split(/\s/)[0];
}

export class Review {
	plan: SwarmPlan;
	files: Ownership;
	root: string;
	base: string;
	branch: string;
	required = new Set<string>();
	pending = new Map<string,{head?:string;check:string}>();
	tests = new Set<string>();
	tested?: string;
	pass?: string;
	landed = new Map<string,string>();
	ownersByCommit = new Map<string,string>();
	checked = new Set<string>();
	staticOnly: boolean;
	constructor(plan:SwarmPlan,dir:string,root:string,base:string,branch:string) {
		this.plan=plan;
		this.files=new Ownership(plan,dir);
		this.root=root;
		this.base=base;
		this.branch=branch;
		const instructions=[plan.goal,...plan.members.map(m=>m.brief)].join("\n");
		this.staticOnly=/\bgit diff --check\b/.test(instructions) &&
			/\b(?:no live edits|static review only|documentation only)\b/i.test(instructions);
		if (/\bpython(?:3)?\s+(?:-B\s+)?-m unittest\b/.test(instructions)) this.required.add("unittest");
		if (/\bpython(?:3)?\s+(?:-B\s+)?improve_checks\.py\b/.test(instructions)) this.required.add("improve_checks.py");
		for (const [,file] of instructions.matchAll(/\bnode\s+(?:--experimental-strip-types\s+)?(?:\.\/)?(tests?\/[\w./-]+\.[cm]?[jt]s)\b/g))
			this.required.add(file!);
	}
	observe(cwd:string,e:RpcEvent) {
		const id=String(e.toolCallId);
		if (e.type==="tool_execution_start" && e.toolName==="bash") {
			const command=String((e.args as any)?.command??"").trim();
			const check=this.staticOnly && (command==="git diff --check "+this.base+" HEAD" ||
				command==="git diff --check "+this.base+"..HEAD") ? "static diff" : checkName(command);
			if (check) {
				this.pass=undefined;
				this.pending.set(id,{head:cleanHead(cwd),check});
			}
		}
		if (e.type!=="tool_execution_end") return;
		const start=this.pending.get(id);
		this.pending.delete(id);
		if (!start) return;
		const text=(e.result as any)?.content?.map((p:any)=>p.text).join("\n")??"";
		const ok=e.isError===false && start.head && start.head===cleanHead(cwd)
			&& !/Ran 0 tests?\b|no tests (?:ran|found)|^FAILED\b/im.test(text)
			&& (start.check!=="unittest" || (/Ran [1-9]\d* tests?\b/.test(text) && /^OK\b/m.test(text)));
		if (!ok || this.tested!==start.head) this.tests.clear();
		this.tested=ok?start.head:undefined;
		if (ok) this.tests.add(start.check);
	}
	tip() {
		return gitCheck(this.root,"rev-parse","--verify",this.branch+"^{commit}");
	}
	// Called before a post is accepted. Returns the state change to apply after the board accepts it.
	post(id:string,role:string,cwd:string,text:string,result:boolean,to:string[],tested?:string) {
		const match=status.exec(text.trim());
		const verb=match?.[1]?.toUpperCase();
		const sha=match?.[2]?.toLowerCase()??"";
		if (role==="verifier" && result) {
			const head=this.tip();
			if (verb!=="PASS" || sha!==head || !to.includes("coordinator")) throw Error("The current team tip is "+head+". Verify that commit, then send PASS with its full SHA as a result to coordinator. Report defects as messages.");
			if (tested!==head || cleanHead(cwd)!==head || this.tested!==head || this.pending.size || !this.tests.size)
				throw Error("Run a successful standalone test in a clean verifier checkout at the current team tip before PASS.");
			for (const check of this.required) if (!this.tests.has(check)) throw Error("Missing successful verifier check: "+check);
			this.audit(head);
			return ()=>{this.pass=head;};
		}
		if (verb==="PASS") throw Error("Only the verifier can post PASS as a result.");
		if (!verb) return;
		const tasks=[...this.files.tasks];
		const owned=tasks.filter(([,owner])=>owner===id).map(([key])=>key);
		const ids=[...new Set(text.toUpperCase().match(/\bT\d{2}\b/g)??[])];
		if (verb==="BLOCKED") {
			const affected=role==="verifier"?[...this.landed.keys()]:owned.length?owned:[id];
			const targets=affected.filter(k=>ids.includes(k));
			return ()=>{
				this.pass=undefined;
				this.tests.clear();
				for (const k of targets.length?targets:affected) this.landed.delete(k);
			};
		}
		if (role!=="worker") throw Error("Only workers can start or land tasks.");
		if (ids.some(k=>!owned.includes(k))) throw Error("Only report your assigned task IDs: "+owned.join(", "));
		const keys=ids.length?ids:owned.length===1?owned:owned.length?[]:[id];
		if (!keys.length) throw Error("Specify the task IDs you completed.");
		if (verb==="START") return ()=>{this.pass=undefined;for (const k of keys) this.landed.delete(k);};
		if (!full.test(sha) || gitCheck(cwd,"rev-parse","HEAD")!==sha)
			throw Error("LANDED must use your full HEAD SHA from git rev-parse HEAD.");
		const head=this.tip();
		if (sha===this.base) throw Error("No new commit.");
		gitCheck(this.root,"merge-base","--is-ancestor",this.base,sha);
		try { gitCheck(this.root,"merge-base","--is-ancestor",sha,head); }
		catch {
			throw Error("Your commit "+sha+" is not on "+this.branch+" (team tip "+head+"). Check git status, rebase, retest and push before LANDED. If blocked, report the failure and park.");
		}
		if (cleanHead(cwd)!==sha) throw Error("The commit landed but the checkout is dirty. Inspect git status --short and report unexpected files as BLOCKED. Do not repeat LANDED until clean.");
		this.files.diff(this.root,id,[sha+"^",sha],false);
		gitCheck(this.root,"diff","--check",this.base,head);
		return ()=>{
			this.pass=undefined;
			this.ownersByCommit.set(sha,id);
			for (const k of keys) this.landed.set(k,sha);
		};
	}
	audit(head:string) {
		const workers=this.plan.members.filter(m=>m.role==="worker");
		const expected=workers.flatMap(m=>{
			const keys=[...this.files.tasks].filter(([,owner])=>m.id===owner).map(([key])=>key);
			return keys.length?keys:[m.id];
		});
		const missing=expected.filter(k=>!this.landed.has(k));
		if (missing.length) throw Error("Missing proven landings: "+missing.join(", "));
		if (head===this.base || ![...this.landed.values()].includes(head)) throw Error("No worker proved the current team tip.");
		for (const sha of new Set(this.landed.values())) gitCheck(this.root,"merge-base","--is-ancestor",sha,head);
		gitCheck(this.root,"diff","--check",this.base,head);
		if (gitCheck(this.root,"rev-list","--merges",this.base+".."+head)) throw Error("Unexpected merge. Use a linear team history.");
		// Walk backwards from each landed tip. Earlier commits in that worker's batch
		// must obey the same file boundaries, even if their changes were later reverted.
		let owner:string|undefined;
		for (const sha of gitCheck(this.root,"rev-list",this.base+".."+head).split("\n")) {
			owner=this.ownersByCommit.get(sha)??owner;
			if (!owner) throw Error("Unattributed commit "+sha);
			const key=owner+":"+sha;
			if (!this.checked.has(key)) {
				this.files.diff(this.root,owner,[sha+"^",sha],false);
				this.checked.add(key);
			}
		}
	}
	finish() {
		const head=this.tip();
		if (this.pass!==head) throw Error("Missing a current PASS backed by successful verifier tests.");
		this.audit(head);
		return head;
	}
}

