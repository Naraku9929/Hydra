import { closeSync, existsSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { exportModel } from "./lab-blender.ts";

export type Target = {project:string;folder:string;required:Record<string,string>;blender?:string;exchange?:string};
type Call = (name:string,args:object)=>Promise<any>;
const asset="EditorToolset.AssetToolset.", level="EditorToolset.LevelToolset.", bp="BlueprintToolsets.BlueprintToolset.";
const scripting="editor_toolset.toolsets.python_scripting.PythonScriptingTools.";
const widget="UMGEditor.WidgetBlueprintEditorSubsystem.";
const id=/^[A-Za-z0-9_]+$/;
function packagePath(t:Target,name:string,kind:string){
	if (!/^\/Game\/\w+$/.test(t.folder) || !id.test(name)) throw Error("Use a bare asset name without extension.");
	const base=resolve(dirname(t.project),"Content",t.folder.slice(6));
	const path=join(base,name+(kind==="World"?".umap":".uasset"));
	for (const dir of [dirname(base),base,path]) {
		if (existsSync(dir) && realpathSync(dir).toLowerCase()!==dir.toLowerCase()) throw Error("Unexpected link in asset path");
	}
	return path;
}

export function checkPackage(t:Target,name:string,kind:string){
	const file=packagePath(t,name,kind);
	if (!existsSync(file)) throw Error("Missing saved package: "+file);
	const bytes=statSync(file).size;
	const fd=openSync(file,"r");
	try {
		const tag=Buffer.alloc(4);
		if (bytes<128 || readSync(fd,tag,0,4,0)!==4 || tag.readUInt32LE()!==0x9e2a83c1)
			throw Error("Invalid Unreal package: "+file+". Use native editor tools, never text.");
	} finally { closeSync(fd); }
	return bytes;
}

export function checkRequired(t:Target){
	return Object.entries(t.required).map(([name,kind])=>{
		const bytes=checkPackage(t,name,kind);
		return [name,bytes,statSync(packagePath(t,name,kind),{bigint:true}).mtimeNs].join(":");
	}).join("|");
}

export async function editorScript(call:Call,content:string){
	const response=await call(scripting+"execute_python",{script:{language:"Python",content}});
	try {return JSON.parse(response.returnValue);}
	catch {throw Error("Unreal editor script failed: "+String(response.returnValue).slice(0,500));}
}

export async function ensureClean(call:Call){
	const dirty=await editorScript(call,"[unreal.EditorLoadingAndSavingUtils.get_dirty_map_packages(),unreal.EditorLoadingAndSavingUtils.get_dirty_content_packages()]");
	if (!Array.isArray(dirty)||dirty.length!==2||dirty.some(x=>!Array.isArray(x)||x.length))
		throw Error("Save unsaved editor work before switching levels.");
	if ((await call("EditorToolset.EditorAppToolset.IsPIERunning",{})).returnValue!==false) throw Error("Stop PIE before changing levels.");
}

// GetAssetClass returns the generated class for a Blueprint in UE 5.9.
function matches(found:string,name:string,expected:string){
	return found===expected || (["Blueprint","WidgetBlueprint"].includes(expected) && found===name+"_C");
}
export async function inspect(t:Target,call:Call,name:string,expected:string){
	const bytes=checkPackage(t,name,expected);
	const assetPath=t.folder+"/"+name;
	const found=(await call(asset+"GetAssetClass",{assetPath})).returnValue;
	if (!matches(found,name,expected)) throw Error(assetPath+": expected "+expected+", found "+found);
	if ((await call(asset+"IsDirty",{assetPath})).returnValue!==false) throw Error("Save "+assetPath+" first.");
	return {assetPath,kind:found,bytes};
}

// Discovery can report incomplete work. Only audit may certify the full manifest.
export async function projectView(t:Target,call:Call,signal?:AbortSignal) {
	const currentLevel=(await call(level+"GetCurrentLevel",{})).returnValue;
	const assets=[];
	for (const [name,expected] of Object.entries(t.required??{})) {
		signal?.throwIfAborted();
		const assetPath=t.folder+"/"+name;
		const info={name,expected,assetPath,refPath:assetPath+"."+name};
		try {
			const {kind,bytes}=await inspect(t,call,name,expected);
			assets.push({...info,kind,bytes,saved:true});
		} catch (error) {
			signal?.throwIfAborted();
			if (!(error instanceof Error) || error.name!=="Error") throw error;
			assets.push({...info,issue:error.message.slice(0,300)});
		}
	}
	return {project:t.project,currentLevel,folder:t.folder,assets,
		next:"Reuse saved assets. Inspect issues before editing. Use tools with the toolset name, then schema for the exact method. Use audit for final verification."};
}

export async function audit(t:Target,call:Call){
	const saved=[];
	for (const [name,kind] of Object.entries(t.required)) saved.push(await inspect(t,call,name,kind));
	return {verifiedPackages:saved};
}

// Populate only an empty, saved level in the approved folder. Never change project defaults.
export async function stage(t:Target,call:Call,name:string,args:any){
	const {gameMode,mesh}=args;
	for(const [n,kind] of [[name,"World"],[gameMode,"Blueprint"],[mesh,"StaticMesh"]]){
		if(typeof n!=="string" || t.required[n]!==kind) throw Error("Use required level name and args.gameMode and args.mesh.");
		await inspect(t,call,n,kind);
	}
	await ensureClean(call);
	const path=t.folder+"/"+name;
	const result=await editorScript(call,[
		"world=unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()",
		"actors=unreal.get_editor_subsystem(unreal.EditorActorSubsystem)",
		"if world.get_path_name().split('.')[0]!="+JSON.stringify(path)+" or actors.get_all_level_actors(): raise ValueError('Open the empty target level first')",
		"mode=unreal.EditorAssetLibrary.load_blueprint_class("+JSON.stringify(t.folder+"/"+gameMode)+")",
		"model=unreal.EditorAssetLibrary.load_asset("+JSON.stringify(t.folder+"/"+mesh)+")",
		"if not mode or not model: raise ValueError('Missing mode or mesh')",
		"settings=world.get_world_settings()",
		"settings.set_editor_property('default_game_mode',mode)",
		"table=actors.spawn_actor_from_object(model,unreal.Vector(0,0,0))",
		"light=actors.spawn_actor_from_class(unreal.DirectionalLight,unreal.Vector(30,0,400),unreal.Rotator(roll=0,pitch=-55,yaw=-35))",
		"[settings.get_editor_property('default_game_mode'),table,light]"
	].join("\n"));
	if (!Array.isArray(result)||result.length!==3||!result.every(Boolean)) throw Error("Incomplete scene setup. Inspect the level.");
	if ((await call(level+"GetCurrentLevel",{})).returnValue!==path) throw Error("Level changed before saving.");
	await call(level+"SaveCurrentLevel",{});
	return {actors:result,level:await inspect(t,call,name,"World")};
}

const parents:Record<string,string>={GameModeBase:"Engine",Actor:"Engine",PlayerController:"Engine",Pawn:"Engine",UserWidget:"UMG",ActorComponent:"Engine",GameStateBase:"Engine",HUD:"Engine"};
export async function buildAsset(t:Target,call:Call,name:string,args:any){
	const recipe=args.kind;
	if (!["level","blueprint","material","table","card","chip","die","actor"].includes(recipe))
		throw Error('Use action project to inspect existing assets. For creation specify args.kind, e.g. {"kind":"blueprint","parent":"GameModeBase"}.');
	const parent=args.parent??"Actor";
	const kind=recipe==="level"?"World":recipe==="material"?"Material":recipe==="blueprint"?
		(parent==="UserWidget"?"WidgetBlueprint":"Blueprint"):recipe==="actor"?"SkeletalMesh":"StaticMesh";
	const path=packagePath(t,name,kind);
	if(t.required[name] && t.required[name]!==kind) throw Error("Required class for "+name+" is "+t.required[name]);
	const assetPath=t.folder+"/"+name;
	const blueprint={refPath:assetPath+"."+name};
	const exists=existsSync(path);
	if (exists) {
		checkPackage(t,name,kind);
		if (!matches((await call(asset+"GetAssetClass",{assetPath})).returnValue,name,kind)) throw Error("Asset class mismatch "+assetPath);
		if (recipe!=="blueprint") return inspect(t,call,name,kind);
	} else {
		if ((await call(asset+"Exists",{path:assetPath})).returnValue!==false) throw Error("Already registered. Inspect "+assetPath);
		if (recipe==="level") {
			await ensureClean(call);
			const current=(await call(level+"GetCurrentLevel",{})).returnValue;
			if (current && (await call(asset+"IsDirty",{assetPath:current})).returnValue!==false)
				throw Error("Current level is unsaved. Ask user to save or switch to the intended map.");
			await call(level+"CreateLevel",{levelPath:assetPath,bWorldPartition:false});
			if ((await call(level+"GetCurrentLevel",{})).returnValue!==assetPath) throw Error("New level is not current. Inspect before saving.");
			await call(level+"SaveCurrentLevel",{});
		} else if (recipe==="blueprint") {
			if(!Object.hasOwn(parents,parent)) throw Error("Unsupported parent. Choose "+Object.keys(parents).join(", "));
			const ref={refPath:"/Script/"+parents[parent]+"."+parent};
			if (parent==="UserWidget") await call(widget+"CreateWidgetBlueprint",{folderPath:t.folder,assetName:name,parentClass:ref});
			else await call(bp+"Create",{folderPath:t.folder,assetName:name,assetType:ref});
		} else if(recipe==="material") {
			await call("EditorToolset.MaterialToolset.CreateMaterial",{folderPath:t.folder,assetName:name});
		} else {
			const fbx=await exportModel(t,name,recipe,args.color);
			const imported=await editorScript(call, [
				"task=unreal.AssetImportTask()",
				"task.filename="+JSON.stringify(fbx),
				"task.destination_path="+JSON.stringify(t.folder),
				"task.destination_name="+JSON.stringify(name),
				"task.automated=True",
				"task.replace_existing=False",
				"task.save=True",
				"options=unreal.FbxImportUI()",
				"options.automated_import_should_detect_type=False",
				"options.import_as_skeletal="+(recipe==="actor"?"True":"False"),
				"options.mesh_type_to_import=unreal.FBXImportType.FBXIT_"+(recipe==="actor"?"SKELETAL":"STATIC")+"_MESH",
				"options.import_animations="+(recipe==="actor"?"True":"False"),
				"options.import_materials=True",
				"options.static_mesh_import_data.combine_meshes=True",
				"task.options=options",
				"unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])",
				"list(task.imported_object_paths)"
			].join("\n"));
			if (!Array.isArray(imported)||!imported.length) throw Error("FBX import produced no assets.");
			if (recipe==="actor" && !imported.some(p=>String(p).includes("Anim"))) {
				const classes=await Promise.all(imported.map(p=>call(asset+"GetAssetClass",{assetPath:String(p).split(".")[0]})));
				if (!classes.some(c=>c.returnValue==="AnimSequence")) throw Error("Mesh imported without animation. Inspect: "+imported.join(", "));
			}
		}
	}
	if(kind==="WidgetBlueprint"){
		const compiled=await call(widget+"CompileWidgetBlueprint",{widgetBlueprint:blueprint});
		if (compiled.returnValue!==true) throw Error("Widget compile failed: "+assetPath);
	} else if(recipe==="blueprint"){
		const errors=(await call(bp+"CompileBlueprint",{blueprint})).returnValue;
		if (!Array.isArray(errors)||errors.some(e=>/error:/i.test(e))) throw Error("Compile failed: "+JSON.stringify(errors));
	}
	if(recipe==="blueprint"||recipe==="material") await call(asset+"SaveAsset",{assetPath});
	return inspect(t,call,name,kind);
}
