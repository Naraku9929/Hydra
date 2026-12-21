// One project-bound Unreal MCP tool for the approved task plan. No automatic retries of editor actions.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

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
	async function connect() {
		await rpc("initialize", {protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"Swarmstead-"+member,version:"1.0"}});
		await rpc("notifications/initialized", {});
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
		if (result.structuredContent) return result.structuredContent;
		try { return JSON.parse(text); } catch { return text; }
	}
	pi.registerTool({
		name:"ue_mcp", label:"Unreal 5.9 MCP", executionMode:"sequential",
		description:"Project "+target.project+". "+(writer?"Builder has live editor access.":"Read-only inspection.")+
			" Use tools with name EditorToolset.LevelToolset or BlueprintToolsets.BlueprintToolset. Copy an exact returned name into schema, then call with args as a JSON object. Use list with a filter to find other toolsets.",
		parameters:Type.Object({
			action: Type.String({enum:["list","tools","schema","call"]}),
			name: Type.Optional(Type.String()),
			args: Type.Optional(Type.Object({}, {additionalProperties:true})),
			filter: Type.Optional(Type.String({description:"Substring filter for list or tools"})),
			offset: Type.Optional(Type.Integer({minimum:0})),
		}),
		async execute(_id, params, signal) {
			const {action, name="", args={}, filter="", offset=0} = params;
			if (action === "call" && offset) throw Error("Cannot page a live action. Inspect its result instead.");
			await (connected ??= connect());
			let value;
			if (action === "list" || action === "tools") {
				const lines = action === "list"
					? String(await invoke("list_toolsets",{},signal)).split("\n").filter(l=>l.startsWith("- ") && l.includes(":")).map(l=>l.slice(2,l.indexOf(":")))
					: (await invoke("describe_toolsets",{toolset_names:[name],include_schemas:false},signal)).toolsets?.[name]?.tools?.map((t:{name:string})=>t.name);
				if (!lines) throw Error("Unknown toolset. Use list with a filter.");
				value = lines.filter((l:string)=>l.toLowerCase().includes(filter.toLowerCase())).join("\n") || "No matching tools";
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
					if (!writer && (schema.annotations?.accessMode !== "read" || schema.annotations?.readOnlyHint !== true))
						throw Error("Only the builder can change the live editor.");
					value = await invoke("call_tool",{toolset_name:name.slice(0,dot),tool_name:name.slice(dot+1),arguments:args},signal);
				}
			} else throw Error("Unknown Unreal action");
			const raw = typeof value === "string" ? value : JSON.stringify(value);
			const end = offset+4000;
			const text = raw.slice(offset,end)+(raw.length>end ? "\n[truncated at "+end+(action==="call"?". Do not repeat writes.]":". Continue with offset "+end+"]") : "");
			return {content:[{type:"text",text}],details:{}};
		},
	});
}
