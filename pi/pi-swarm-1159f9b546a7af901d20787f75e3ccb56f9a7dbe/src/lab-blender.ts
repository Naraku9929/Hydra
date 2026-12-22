// Protocol used by the installed Blender 5.x add-on: one JSON line per command.
// Only fixed recipes go across the socket. Never accept scripts or paths from a worker.
import { createConnection } from "node:net";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import type { Target } from "./lab-assets.ts";

export function blenderRequest(command:"get_scene_info"|"run_python",params:object) {
	return new Promise<any>((resolve,reject)=>{
		const socket=createConnection({host:"127.0.0.1",port:55558});
		const timer=setTimeout(()=>finish(Error("Blender timeout. Inspect before retrying.")),15000);
		function finish(err?:Error,value?:any){
			clearTimeout(timer);
			socket.destroy();
			if(err) reject(err); else resolve(value);
		}
		let text="";
		socket.setEncoding("utf8");
		socket.on("error",finish);
		socket.on("end",()=>finish(Error("Blender closed without a complete response")));
		socket.on("connect",()=>socket.write(JSON.stringify({command,params})+"\n"));
		socket.on("data",chunk=>{
			text+=chunk;
			if(text.length>64000) return finish(Error("Oversized Blender response"));
			if(!text.includes("\n")) return;
			try{
				const message=JSON.parse(text.split("\n")[0]!);
				finish(message.error?Error(String(message.error)):undefined,message);
			} catch {finish(Error("Invalid Blender response"));}
		});
	});
}

export async function exportModel(t:Target,name:string,kind:string,color="18564C"){
	if(!t.blender||!t.exchange) throw Error("Blender unavailable. Use native Unreal assets.");
	if(!["table","card","chip","die","actor"].includes(kind)||!/^\w+$/.test(name)||!/^([0-9a-f]{6})$/i.test(color)) throw Error("Choose table/card/chip/die/actor and six hex digits for color.");
	if((await blenderRequest("get_scene_info",{})).name!==t.blender) throw Error("Blender scene changed. Reopen Run tasks.");
	const dir=join(t.exchange,randomUUID());
	mkdirSync(dir);
	const file=join(dir,name+".fbx");
	const done=join(dir,"done.json");
	const params=JSON.stringify({file,done,name,kind,color,scene:t.blender});
	const code="import json\np=json.loads("+JSON.stringify(params)+")\n"+recipe;
	await blenderRequest("run_python",{code});
	// The add-on returns after 500 ms, sometimes before its main-thread callback completes.
	for(let i=0;i<300&&!existsSync(done);i++) await sleep(100);
	if(!existsSync(done)) throw Error("No Blender export acknowledgement. Do not repeat the write.");
	const result=JSON.parse(readFileSync(done,"utf8"));
	if(result.error) throw Error(result.error);
	if(statSync(file).size<1024 || !readFileSync(file).subarray(0,18).equals(Buffer.from("Kaydara FBX Binary"))) throw Error("Invalid binary FBX.");
	return file;
}

const recipe=String.raw`
import bpy, os, math
from mathutils import Vector
win=bpy.context.window
original=win.scene
temp=None
made=[]
mats=[]
actions=set(bpy.data.actions)
report={}
def material(label,color,metal):
    m=bpy.data.materials.new(p["name"]+"_"+label)
    mats.append(m)
    m.diffuse_color=tuple((int(color[i:i+2],16)/255)**2.2 for i in (0,2,4))+(1,)
    m.metallic=metal
    m.roughness=.35 if metal else .76
    return m
def part(loc,size,mat,sides=0,bone="root",bevel=.005):
    if sides:
        bpy.ops.mesh.primitive_cylinder_add(vertices=sides,radius=1,depth=2,location=loc)
    else:
        bpy.ops.mesh.primitive_cube_add(size=2,location=loc)
    ob=bpy.context.object
    made.append(ob)
    ob.scale=tuple(v/2 for v in size)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    ob.data.materials.append(mat)
    mod=ob.modifiers.new("Rounded edges","BEVEL")
    mod.width=bevel
    mod.segments=3
    bpy.ops.object.modifier_apply(modifier=mod.name)
    if p["kind"]=="actor":
        ob.vertex_groups.new(name=bone).add(list(range(len(ob.data.vertices))),1.0,"REPLACE")
try:
    if original.name!=p["scene"] or bpy.context.mode!="OBJECT":
        raise ValueError("Keep approved Blender scene in Object mode")
    temp=bpy.data.scenes.new("SwarmExport")
    win.scene=temp
    felt=material("Enamel",p["color"],0)
    rim=material("Brass","CD9851",.72)
    dark=material("Base","292538",.12)
    kind=p["kind"]
    if kind=="table":
        part((0,0,.06),(.96,.96,.12),dark,48,bevel=.03)
        part((0,0,.38),(.38,.38,.64),dark,24,bevel=.035)
        part((0,0,.65),(.54,.54,.10),rim,32,bevel=.018)
        part((0,0,.74),(2.2,1.55,.14),dark,64,bevel=.04)
        part((0,0,.809),(2.14,1.49,.028),rim,64)
        part((0,0,.824),(2.04,1.39,.018),felt,64)
    elif kind=="actor":
        part((0,0,.76),(.54,.38,.8),felt,bevel=.07)
        part((0,0,1.42),(.55,.45,.42),rim,bevel=.08)
        part((0,-.21,1.45),(.41,.07,.14),dark,bevel=.03)
        for sign in (-1,1):
            part((sign*.17,0,.19),(.23,.31,.38),dark,bevel=.04)
            part((sign*.54,0,1.02),(.52,.18,.18),rim,bone="wave" if sign>0 else "root",bevel=.04)
    elif kind=="chip":
        part((0,0,.002),(.04,.04,.004),rim,48,bevel=.0004)
        part((0,0,.004),(.032,.032,.001),felt,48,bevel=.0002)
    elif kind=="card":
        part((0,0,.0005),(.075,.13,.001),felt,6,bevel=.0002)
    else:
        part((0,0,.015),(.03,.03,.03),felt,bevel=.002)
        for axis in range(3):
            for sign in (-1,1):
                n=axis+1 if sign>0 else 6-axis
                dots=([(0,0)] if n%2 else [])+([(-1,-1),(1,1)] if n>=2 else [])+([(-1,1),(1,-1)] if n>=4 else [])+([(-1,0),(1,0)] if n==6 else [])
                for a,b in dots:
                    xyz=[0.,0.,0.]
                    xyz[axis]=sign*.015
                    xyz[(axis+1)%3]=a*.007
                    xyz[(axis+2)%3]=b*.007
                    part(xyz,(.003,.003,.003),rim,bevel=.0014)
    bpy.ops.object.select_all(action="SELECT")
    if len(made)>1: bpy.ops.object.join()
    mesh=bpy.context.object
    mesh.name=p["name"]
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    if kind=="actor":
        bpy.ops.object.armature_add(enter_editmode=True,location=(0,0,0))
        arm=bpy.context.object
        root=arm.data.edit_bones[0]
        root.name="root"
        wave=arm.data.edit_bones.new("wave")
        wave.head=(.27,0,1.02)
        wave.tail=(.8,0,1.02)
        wave.parent=root
        bpy.ops.object.mode_set(mode="OBJECT")
        mesh.modifiers.new("Rig","ARMATURE").object=arm
        mesh.parent=arm
        pose=arm.pose.bones["wave"]
        pose.rotation_mode="XYZ"
        temp.frame_start=1
        temp.frame_end=48
        for frame,degrees in [(1,0),(13,65),(24,28),(35,65),(48,0)]:
            pose.rotation_euler.x=math.radians(degrees)
            pose.keyframe_insert(data_path="rotation_euler",frame=frame)
        arm.animation_data.action.name=p["name"]+"_Wave"
        mesh.select_set(True)
    status=bpy.ops.export_scene.fbx(filepath=p["file"],use_selection=True,object_types={"MESH","ARMATURE"},add_leaf_bones=False,bake_anim=kind=="actor",bake_anim_use_all_actions=False,bake_anim_use_nla_strips=False)
    if "FINISHED" not in status: raise RuntimeError("FBX export cancelled")
except Exception as exc:
    report={"error":str(exc)}
finally:
    if temp is not None:
        if bpy.context.mode!="OBJECT": bpy.ops.object.mode_set(mode="OBJECT")
        win.scene=original
        for obj in list(temp.objects):
            data=obj.data
            bpy.data.objects.remove(obj,do_unlink=True)
            if data and not data.users: bpy.data.batch_remove(ids=[data])
        bpy.data.scenes.remove(temp)
        for mat in mats:
            if not mat.users: bpy.data.materials.remove(mat)
        for action in set(bpy.data.actions)-actions:
            if not action.users: bpy.data.actions.remove(action)
    with open(p["done"]+".tmp","x") as out: json.dump(report,out)
    os.replace(p["done"]+".tmp",p["done"])
result="finished"
`;
