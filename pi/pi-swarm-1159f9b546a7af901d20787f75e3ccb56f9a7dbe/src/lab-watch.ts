import type { RpcEvent } from "./controller/rpc.ts";

export class TurnWatch {
	started = 0;
	count = 0;
	failures = 0;
	recent: {key:string;failed:boolean}[]=[];
	active = new Map<string,string>();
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
	event(e:RpcEvent) {
		const call=String(e.toolCallId);
		if (e.type==="tool_execution_start") {
			const args=e.args as any;
			const key=String(e.toolName)+":"+String(args?.command??args?.path??JSON.stringify(args)).trim().slice(0,512);
			this.active.set(call,key);
		}
		if (e.type!=="tool_execution_end") return;
		const key=this.active.get(call)??String(e.toolName);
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
		if (this.interrupt || this.active.size) return;
		if (this.pause || now-this.started>=300_000) {
			this.pause??="five minutes without yielding";
			this.held=true;
			return this.interrupt="blocked";
		}
		if (waiting && (this.count>=12 || now-this.started>=120_000)) return this.interrupt="rotate";
	}
}

