import type { RpcEvent } from "./controller/rpc.ts";
import { toolSeconds } from "./lab-tools.ts";

// The coordinator is Pi's main session, so child RPC watchdogs never see its tools.
// Check between tools, including successful no-ops and invalid calls refused by Pi.
export class CoordinatorWatch {
	private calls: string[]=[];
	private failures=0;
	private steps=0;
	private started=0;
	reason?: string;
	begin(now:number) {
		this.calls=[];
		this.failures=this.steps=0;
		this.started=now;
		this.reason=undefined;
	}
	before(tool:string,input:unknown) {
		const command=tool==="bash" ? (input as {command?:string})?.command : undefined;
		const key=tool+":"+String(command??JSON.stringify(input)).trim().replace(/\s+/g," ").slice(0,1024);
		this.calls.push(key);
		this.calls=this.calls.slice(-8);
		if (typeof command==="string" && /^\s*(?:echo\s+["']?(?:swarm_triage|\/swarm triage)|\/swarm\s+triage|post_message|read_board|swarm_wait|swarm_finish)\b/i.test(command))
			this.reason="A swarm command was sent to the shell. Use the board tools.";
		else if (this.calls.filter(x=>x===key).length>=3)
			this.reason="Repeated "+tool+" call without yielding.";
		else if (this.calls.length===8 && new Set(this.calls).size<=4)
			this.reason="Repeating coordinator tool cycle.";
		return this.reason;
	}
	after(results:readonly {isError?:boolean}[],now:number) {
		for (const r of results) this.failures=r.isError?this.failures+1:0;
		if (!results.length) return this.reason;
		if (this.failures>=3) this.reason??="Three consecutive coordinator tools failed.";
		if (++this.steps>=12 || now-this.started>=300_000)
			this.reason??="Coordinator reached its turn limit.";
		return this.reason;
	}
}

export class TurnWatch {
	started = 0;
	count = 0;
	failures = 0;
	recent: {key:string;failed:boolean}[]=[];
	active = new Map<string,{key:string;tool:string;deadline:number;seconds:number}>();
	pause?: string;
	interrupt?: "rotate"|"blocked";
	held = false;

	begin(now:number) {
		this.started=now;
		this.count=0;
		this.active.clear();
		this.interrupt=undefined;
	}
	resume() {
		this.held=false;
		this.pause=undefined;
		this.failures=0;
		this.recent=[];
	}
	event(e:RpcEvent,now=performance.now()) {
		const call=String(e.toolCallId);
		if (e.type==="tool_execution_start") {
			const args=e.args as any;
			const key=String(e.toolName)+":"+String(args?.command??args?.path??JSON.stringify(args)).trim().slice(0,512);
			const tool=String(e.toolName);
			const seconds=toolSeconds(tool,args);
			// Allow the native shell timeout to return a useful error before RPC abort.
			this.active.set(call,{key,tool,seconds,deadline:now+seconds*1000+(tool==="bash"?5000:0)});
		}
		if (e.type!=="tool_execution_end") return;
		const key=this.active.get(call)?.key??String(e.toolName);
		this.active.delete(call);
		this.count++;
		const failed=Boolean(e.isError);
		this.failures=failed?this.failures+1:0;
		if (!failed && ["post_message","write","edit"].includes(String(e.toolName))) {
			this.recent=[];
			return;
		}
		this.recent.push({key,failed});
		this.recent=this.recent.slice(-10);
		const same=this.recent.filter(entry=>entry.key===key);
		if (failed && same.filter(entry=>entry.failed).length>=2)
			this.pause="the same "+e.toolName+" operation failed twice";
		else if (this.failures>=4) this.pause="four consecutive tools failed";
		else if (same.length>=5) this.pause="repeated "+e.toolName+" operation without progress";
		else if (this.recent.length===10 && new Set(this.recent.map(r=>r.key)).size<=3)
			this.pause="a repeating tool cycle";
	}
	decide(now:number,waiting:boolean) {
		if (this.interrupt) return;
		if (this.active.size) {
			const overdue=[...this.active.values()].find(call=>now>=call.deadline);
			if (!overdue) return;
			this.pause=overdue.tool+" exceeded its "+overdue.seconds+"s limit"+
				(overdue.tool==="ue_mcp" ? ". Inspect the project before retrying any editor change" : "");
		}
		if (this.pause || now-this.started>=300_000) {
			this.pause??="five minutes without yielding";
			this.held=true;
			return this.interrupt="blocked";
		}
		if (waiting && (this.count>=12 || now-this.started>=120_000)) return this.interrupt="rotate";
	}
}

