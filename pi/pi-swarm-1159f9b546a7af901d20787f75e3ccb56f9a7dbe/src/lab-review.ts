import type { SwarmPlan } from "./types.ts";
import type { RpcEvent } from "./controller/rpc.ts";
import { cleanHead, gitCheck, Ownership } from "./lab-guard.ts";
import { checkRequired, type Target } from "./lab-assets.ts";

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
	editor?: Target;
	assetCheck?: {id:string;head?:string};
	audited?: string;
	assetStamp?: string;
	constructor(plan:SwarmPlan,dir:string,root:string,base:string,branch:string) {
		if (process.env.LAB_UE_TASK && plan.id && plan.id===process.env.LAB_TASK_ID) {
			const editor=JSON.parse(process.env.LAB_UE_TASK);
			if (editor.folder && editor.required) this.editor=editor;
		}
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
		if (this.editor && e.type==="tool_execution_start" && e.toolName==="ue_mcp" && (e.args as any)?.action==="audit") {
			this.assetCheck={id,head:cleanHead(cwd)};
			this.audited=this.pass=undefined;
		}
		if (e.type==="tool_execution_end" && this.assetCheck?.id===id) {
			const head=this.assetCheck.head;
			this.assetCheck=undefined;
			if (this.editor && head && e.isError===false && head===cleanHead(cwd)) {
				try {
					this.assetStamp=checkRequired(this.editor);
					this.audited=head;
				} catch { this.assetStamp=undefined; }
			}
		}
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
	// Never count a claim from a message, a staged file or a private branch.
	progress() {
		const head=this.tip();
		const confirmed=new Map<string,string>();
		const pending:[string,string][]=[];
		const valid=new Set<string>();
		for (const [id,owner] of [...this.files.tasks].sort(([a],[b])=>a.localeCompare(b))) {
			const sha=this.landed.get(id);
			if (sha && sha!==this.base && this.ownersByCommit.get(sha)===owner) {
				if (!valid.has(sha)) {
					gitCheck(this.root,"merge-base","--is-ancestor",sha,head);
					valid.add(sha);
				}
				confirmed.set(id,sha);
			} else pending.push([id,owner]);
		}
		const passed=this.pass===head && !pending.length;
		const facts="Git team HEAD "+head+". Confirmed: "+
			([...confirmed].map(([k,v])=>k+"="+v.slice(0,10)).join(", ")||"none")+
			". Outstanding: "+(pending.map(([k,v])=>k+" ("+v+")").join(", ")||"none")+
			". Current verifier PASS: "+(passed?"yes":"no")+".";
		return {head,pending,confirmed,passed,facts};
	}
	checkClaim(text:string) {
		const simplified=text.replace(/[*_`]/g,"");
		if (!/\b(?:landed|verified|completed)\b/i.test(simplified) ||
			/\b(?:not|unconfirmed|missing|until|if|before|once|never|hasn't|haven't|no)\b/i.test(simplified)) return;
		const ids=simplified.toUpperCase().match(/\bT\d{2}\b/g);
		if (!ids?.length) return;
		const state=this.progress();
		if (ids.some(id=>!state.confirmed.has(id)) || (/\bverified\b/i.test(simplified) && !state.passed))
			throw Error("Unconfirmed task claim. Only an owner can post LANDED <full SHA> <task ID> after pushing. "+state.facts);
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
			if (this.editor && this.audited!==head) throw Error("Run ue_mcp action audit on this commit before PASS.");
			this.audit(head);
			return ()=>{this.pass=head;};
		}
		if (verb==="PASS") throw Error("Only the verifier can post PASS as a result.");
		if (!verb) { this.checkClaim(text); return; }
		const tasks=[...this.files.tasks];
		const owned=tasks.filter(([,owner])=>owner===id).map(([key])=>key);
		const ids=[...new Set(text.toUpperCase().match(/\bT\d{2}\b/g)??[])];
		if (verb==="BLOCKED") {
			const affected=role==="verifier"?[...this.landed.keys()]:owned.length?owned:[id];
			const targets=affected.filter(k=>ids.includes(k));
			return ()=>{
				this.pass=undefined;
				this.tests.clear();
				// A worker pausing on the next checkpoint cannot erase earlier commits.
				for (const k of targets.length?targets:role==="verifier" || affected.length===1?affected:[]) this.landed.delete(k);
			};
		}
		if (role!=="worker") throw Error("Only workers can start or land tasks.");
		if (ids.some(k=>!owned.includes(k))) throw Error("Only report your assigned task IDs: "+owned.join(", "));
		const keys=ids.length?ids:owned.length===1?owned:owned.length?[]:[id];
		if (!keys.length) throw Error("Specify the task IDs you completed.");
		if (verb==="START") return ()=>{this.pass=undefined;for (const k of keys) this.landed.delete(k);};
		if (this.editor && id==="builder") checkRequired(this.editor);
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
		const changed=this.files.diff(this.root,id,[sha+"^",sha],false).map(file=>file.toLowerCase());
		for (const key of keys) {
			const files=this.files.taskFiles.get(key);
			if (files && !files.some(file=>changed.includes(file)))
				throw Error(key+" has no owned file changed in that commit. Report its own checkpoint after pushing.");
		}
		gitCheck(this.root,"diff","--check",this.base,head);
		return ()=>{
			this.pass=undefined;
			this.ownersByCommit.set(sha,id);
			for (const k of keys) this.landed.set(k,sha);
		};
	}
	audit(head:string) {
		if (this.editor && this.assetStamp!==checkRequired(this.editor)) throw Error("Saved packages changed. Repeat ue_mcp action audit.");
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

