// One project-bound Unreal MCP tool for the approved task plan. No automatic retries of editor actions.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { audit, buildAsset, ensureClean, projectView, stage } from "./lab-assets.ts";
import { setTimeout as sleep } from "node:timers/promises";

const blocked = /^(?:FileSystemToolset|ShellToolset|Engine\.ConsoleSubsystem|editor_toolset\.toolsets\.python_scripting|SourceControl|LiveCodingToolset|PluginToolset|ConfigSettingsToolset|AIAssistantEditor|AgentPluginToolset)(?:\.|$)/i;
const denied = "Use action asset with a bare name and args.kind level/blueprint/material/table/card/chip/die/actor. Filesystem, shell and raw scripts cannot create editor assets here.";

export function registerUnreal(pi: ExtensionAPI, member: string) {
	const env = process.env;
	if (!env.LAB_UE_TASK || !env.LAB_TASK_ID || !env.PI_SWARM_TOOLS || env.LAB_GUARDS !== "1") return;
	const plan = JSON.parse(readFileSync(join(dirname(env.PI_SWARM_TOOLS), "plan.json"), "utf8"));
	const role = plan.members.find((m: {id:string}) => m.id === member)?.role;
	if (plan.id !== env.LAB_TASK_ID || !["worker", "verifier"].includes(role)) return;
	const writer = member === "builder" && role === "worker";
	const target = JSON.parse(env.LAB_UE_TASK);
	if (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535 || !target.instance || !target.project)
		throw Error("Invalid editor target");
	const url = "http://127.0.0.1:" + target.port + "/mcp";
	let next = 0;
	const headers: Record<string,string> = {"Content-Type":"application/json", Accept:"application/json, text/event-stream"};
	async function rpc(method:string, params:object, signal?:AbortSignal) {
		const notify = method.startsWith("notifications/");
		const timeout = AbortSignal.timeout(50000);
		const response = await fetch(url, {
			method:"POST", headers, redirect:"error", signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
			body:JSON.stringify({jsonrpc:"2.0", method, params, id:notify ? undefined : ++next}),
		});
		if (!response.ok) throw Error("Unreal MCP HTTP " + response.status + ". Check the approved editor and restart the run.");
		const body = await response.text();
		if (notify) return;
		const msg = JSON.parse(body.startsWith("{") ? body : body.split(/\r?\n/).find(x=>x.startsWith("data:"))?.slice(5) || body);
		if (msg.error) throw Error(msg.error.message);
		if (method === "initialize") {
			const meta = msg.result._meta?.["com.epicgames.unrealengine/instance"];
			const session = response.headers.get("Mcp-Session-Id");
			if (!session || meta?.instanceId !== target.instance || meta?.projectFile !== target.project)
				throw Error("The editor or project changed. Reopen Run tasks to review it.");
			headers["Mcp-Session-Id"] = session;
			headers["MCP-Protocol-Version"] = msg.result.protocolVersion;
		}
		return msg.result;
	}
	async function connect(signal?:AbortSignal) {
		await rpc("initialize", {protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"Swarmstead-"+member,version:"1.0"}},signal);
		await rpc("notifications/initialized", {},signal);
	}
	let connected: Promise<void> | undefined;
	pi.on("session_shutdown", async () => {
		if (headers["Mcp-Session-Id"]) await fetch(url,{method:"DELETE", headers, redirect:"error",
			signal:AbortSignal.timeout(1500)}).catch(()=>{});
	});
	async function invoke(name:string, args:object, signal?:AbortSignal) {
		const result = await rpc("tools/call",{name,arguments:args},signal);
		const text = result.content?.map((c:{text?:string})=>c.text).filter(Boolean).join("\n") || "";
		if (result.isError) throw Error(text.slice(0,1600) || "Unreal MCP call failed");
		if (/^(?:Not run:|Function .* was called with|Error:|Traceback |Failed to )/i.test(text)) throw Error(text.slice(0,900));
		if (result.structuredContent) return result.structuredContent;
		try { return JSON.parse(text); } catch { return text; }
	}
	pi.registerTool({
		name:"ue_mcp", label:"Unreal 5.9 MCP", executionMode:"sequential",
		description:'Start with {"action":"project"} for the connected level and required assets. List searches toolsets only. Never search disk for Unreal. Project '+target.project+". "+(writer?"Builder has live editor access.":"Read-only inspection.")+
			(target.folder ? " Folder "+target.folder+". Use action audit to verify required packages "+JSON.stringify(target.required)+"."+
			(writer?" Use action asset, name bare e.g. BP_Game, args {kind:blueprint,parent:GameModeBase}. Kinds level, blueprint, material"+(target.blender?", Blender table/card/chip/die or animated robot actor, optional color RRGGBB":"")+". Reuse existing assets.":""):"")+
			" Use tools with name EditorToolset.LevelToolset or BlueprintToolsets.BlueprintToolset. Copy an exact returned name into schema, then call with args as a JSON object. Never write text assets.",
		parameters:Type.Object({
			action: Type.String({enum:["project","list","tools","schema","call",...(target.folder?(writer?["asset","stage","audit"]:["audit"]):[])]}),
			name: Type.Optional(Type.String()),
			args: Type.Optional(Type.Object({}, {additionalProperties:true})),
			filter: Type.Optional(Type.String({description:"Substring filter for list or tools"})),
			offset: Type.Optional(Type.Integer({minimum:0})),
		}),
		async execute(_id, params, signal) {
			const {action, name="", args={}, filter="", offset=0} = params;
			if (["call","asset","stage"].includes(action) && offset) throw Error("Cannot page a live action. Inspect its result instead.");
			if (blocked.test(name)) throw Error(denied);
			await (connected ??= connect(signal).catch(e=>{connected=undefined; throw e;}));
			const call = async (method:string, arguments_:object)=>{
				const idx=method.lastIndexOf(".");
				for(let attempt=0;;attempt++){
					try {
						return await invoke("call_tool",{toolset_name:method.slice(0,idx),tool_name:method.slice(idx+1),arguments:arguments_},signal);
					} catch(error) {
						// Retry only when the editor explicitly confirms nothing was executed.
						if(attempt>=3 || !(error instanceof Error) || !/^Not run: .*slow task.*This call made no changes\./.test(error.message)) throw error;
						await sleep(600*2**attempt,undefined,{signal});
					}
				}
			};
			let value;
			if (action==="project") {
				value=await projectView(target,call,signal);
			} else if(action==="asset" || action==="audit" || action==="stage"){
				if(!target.folder) throw Error("Add UE-ASSETS to the approved task.");
				if(action!=="audit"&&!writer) throw Error("Only the builder can change the live editor.");
				value=action==="stage"?await stage(target,call,name,args):action==="asset"?await buildAsset(target,call,name,args):await audit(target,call);
			} else if (action === "list" || action === "tools") {
				const lines = action === "list"
					? String(await invoke("list_toolsets",{},signal)).split("\n").filter(l=>l.startsWith("- ") && l.includes(":")).map(l=>l.slice(2,l.indexOf(":")))
					: (await invoke("describe_toolsets",{toolset_names:[name],include_schemas:false},signal)).toolsets?.[name]?.tools?.map((t:{name:string})=>t.name);
				if (!lines) throw Error("Unknown toolset. Use list with a filter.");
				value = lines.filter((l:string)=>!blocked.test(l)&&l.toLowerCase().includes(filter.toLowerCase())).join("\n") || 'No matching tools. For assets and the current level use ue_mcp {"action":"project"}.';
			} else if (action === "schema" || action === "call") {
				const dot = name.lastIndexOf(".");
				if (dot<1) throw Error("Use the full name from tools.");
				const schema = (await invoke("describe_tools",{tool_names:[name]},signal)).tools?.[name];
				if (!schema || schema.name !== name) {
					const group = /level/i.test(name) ? "EditorToolset.LevelToolset" :
						/blueprint/i.test(name) ? "BlueprintToolsets.BlueprintToolset" : name.slice(0,dot);
					throw Error("Unknown Unreal tool: "+name+". Discover the exact method first with ue_mcp "+
						JSON.stringify({action:"tools",name:group})+". Do not guess method names.");
				}
				if (action === "schema") value = schema;
				else {
					if (schema.annotations?.accessMode !== "read" || schema.annotations?.readOnlyHint !== true) {
						if(!writer) throw Error("Only the builder can change the live editor.");
						if(target.folder){
							if(!/^(?:EditorToolset\.|BlueprintToolsets\.|UMGEditor\.|UnrealEd\.EditorActorSubsystem\.|AnimBlueprintToolset\.|InputToolset\.|ControlRigEditor\.|LevelSequenceEditor\.|IKRigEditor\.)/.test(name)
								|| /\.(?:Delete|Move|ExitEditor|SaveAll|CreateLevel)$/.test(name)) throw Error(denied);
							for(const match of JSON.stringify(args).matchAll(/\/Game\/[\w/]+/gi))
								if (match[0]!==target.folder && !match[0].startsWith(target.folder+"/")) throw Error("Only edit "+target.folder);
							if(name.endsWith(".LoadLevel")) await ensureClean(call);
							if(/^EditorToolset\.(?:LevelToolset|ActorToolset)\.|^UnrealEd\./.test(name) && !name.endsWith(".LoadLevel")){
								const current=await call("EditorToolset.LevelToolset.GetCurrentLevel",{});
								if(!current.returnValue?.startsWith(target.folder+"/")) throw Error("Open a level inside "+target.folder+" first.");
							}
						}
					}
					value = await call(name,args);
					if(name.endsWith(".CompileBlueprint") && value.returnValue?.some((m:string)=>/^error:/i.test(m))) throw Error(JSON.stringify(value));
				}
			} else throw Error("Unknown Unreal action");
			const raw = typeof value === "string" ? value : JSON.stringify(value);
			const end = offset+4000;
			const text = raw.slice(offset,end)+(raw.length>end ? "\n[truncated at "+end+(action==="call"?". Do not repeat writes.]":". Continue with offset "+end+"]") : "");
			return {content:[{type:"text",text}],details:{}};
		},
	});
}
