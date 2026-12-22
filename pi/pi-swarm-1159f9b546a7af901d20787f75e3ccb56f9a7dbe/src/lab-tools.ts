import type { ChildProcess } from "node:child_process";
import { subscribe } from "node:diagnostics_channel";
import { basename, join } from "node:path";
import { parseBash } from "./guard.ts";
import { inside, landsAt, toolPath } from "./paths.ts";

const searches = new Set(["find","fd","fdfind","rg","ag","grep","egrep","fgrep","rgrep","tree","du","ls","dir","get-childitem","gci","locate","where","whereis"]);
const build = /^(?:(?:python(?:3)?|py)\s+(?:-\S+\s+)*-m\s+(?:unittest|pytest)|pytest|node\s+.*(?:tests?\/|--test)|(?:npm|pnpm|yarn|cargo)\s+(?:run\s+)?(?:test|build)|(?:cmake|dotnet|gradle|msbuild|make|ninja|build\.bat))\b/i;

function commands(command:string,cwd?:string) {
	return parseBash(command,{PWD:cwd}).map(({words})=>{
		let i=0;
		while (i<words.length && (/^\w+=/.test(words[i]!.text) || /^(?:command|env|exec|time|timeout|nice|xargs|sudo)$/i.test(words[i]!.text))) {
			const prefix=words[i++]!.text;
			while (words[i]?.text.startsWith("-")) i++;
			if (prefix==="timeout") i++;
		}
		const name=words[i]?.text.split(/[\\/]/).pop()?.toLowerCase().replace(/\.exe$/,"");
		return {name,args:words.slice(i+1)};
	});
}

function shellSeconds(command:string) {
	const parts=commands(command);
	if (parts.some(({name})=>name && searches.has(name))) return 20;
	return parts.length===1 && build.test(command.trim()) ? 240 : 60;
}

// Pi uses taskkill /T on Windows. If it hangs or fails, stop the shell via
// its original child handle. Never send a signal to a PID supplied by the model.
let observing=false;
function watchWindowsShells() {
	if (observing || process.platform!=="win32") return;
	observing=true;
	const shells=new Map<number,ChildProcess>();
	const taskkill=join(process.env.SystemRoot||"C:\\Windows","System32","taskkill.exe").toLowerCase();
	subscribe("child_process",message=>{
		const child=(message as {process:ChildProcess}).process;
		// Node publishes the handle before setting spawnfile, spawnargs and pid.
		queueMicrotask(()=>{
			if (!child?.spawnfile) return;
			const pid=child.pid;
			if (pid && /^(?:bash|sh|powershell|pwsh)\.exe$/i.test(basename(child.spawnfile))) {
				shells.set(pid,child);
				child.once("exit",()=>shells.delete(pid));
				return;
			}
			if (child.spawnfile.toLowerCase()!==taskkill || child.spawnargs.length!==5 ||
				child.spawnargs.slice(1,4).join(" ")!=="/F /T /PID") return;
			const shell=shells.get(Number(child.spawnargs[4]));
			if (!shell) return;
			// Bound this specific cleanup helper too, so it cannot wait on a stale PID.
			const cleanup=setTimeout(()=>{
				if (child.pid && child.exitCode===null && child.signalCode===null) child.kill();
			},4000);
			cleanup.unref();
			child.once("exit",()=>clearTimeout(cleanup));
			const fallback=setTimeout(()=>{
				if (shell.exitCode!==null || shell.signalCode!==null) return;
				if (shell.kill()) {
					// A surviving descendant can otherwise hold Pi's output pipes open.
					shell.stdout?.destroy();
					shell.stderr?.destroy();
				}
			},1500);
			fallback.unref();
			shell.once("exit",()=>clearTimeout(fallback));
		});
	});
}

// Pi passes the validated object to both tool_call and execute. Its native timeout
// stops the shell process tree and reports a failed tool result to the model.
export function toolSeconds(tool:string,input:any) {
	if (tool==="bash") {
		const max=shellSeconds(String(input?.command??""));
		return Number.isFinite(input?.timeout) && input.timeout>0 ? Math.min(max,input.timeout) : max;
	}
	if (tool==="ue_mcp") return 180;
	return ["find","grep","ls"].includes(tool) ? 20 : 60;
}

export function guardTool(tool:string,input:any,cwd:string,unreal:boolean,scratch?:string) {
	const hint=unreal ? ' Use ue_mcp {"action":"project"} for the connected Unreal project and assets.' : "";
	const refusal="Search only within your worktree or scratch folder. Use . for the current directory."+hint;
	const outside=(path:string)=>{
		if (/^(?:[a-z]:$|[\\/]{2}|~|%|\$)/i.test(path)) return true;
		try {
			const target=toolPath(path,cwd);
			// Check lexical scope before resolving links, especially for remote paths.
			return ![cwd,scratch].some(root=>{
				if (!root || !inside(root,target)) return false;
				const base=landsAt(root), real=landsAt(target);
				return base && real && inside(base,real);
			});
		} catch { return true; }
	};
	if (["ls","find","grep"].includes(tool)) {
		if (outside(input.path??".") || (unreal && /\.uproject/i.test(input.pattern??""))) return refusal;
		if (tool==="find" && /^(?:[\\/]|[a-z]:)|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(input.pattern??"")) return refusal;
		return;
	}
	if (tool!=="bash" || typeof input.command!=="string") return;
	watchWindowsShells();
	input.timeout=toolSeconds(tool,input);
	for (const {name,args} of commands(input.command,cwd)) {
		if (!name) continue;
		const cd=["cd","pushd","set-location"].includes(name);
		if (["bash","sh","eval","pwsh","powershell","cmd"].includes(name)) return "Use one direct command per tool call."+hint;
		if (!cd && !searches.has(name)) continue;
		if (["locate","whereis"].includes(name) || (cd && (!args.length || args[0]?.text==="-"))) return refusal;
		for (const w of args) {
			if (["-L","-follow","--follow","--dereference"].includes(w.text)) return refusal;
			const value=w.text.replace(/^--?[\w-]+=/,"");
			if (w.dynamic || (unreal && /\.uproject/i.test(value))) return refusal;
			if (!value || value.startsWith("-")) continue;
			if (outside(value)) return refusal;
		}
	}
}
