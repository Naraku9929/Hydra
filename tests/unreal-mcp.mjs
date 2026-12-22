// Offline regression test for the scoped Unreal tool. All editor responses are fixtures.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const src=resolve('pi',readdirSync('pi').find(n=>n.startsWith('pi-swarm-')),'src')
const {registerUnreal}=await import(pathToFileURL(join(src,'lab-unreal.ts')).href)
const {audit,buildAsset}=await import(pathToFileURL(join(src,'lab-assets.ts')).href)
const temp=mkdtempSync(join(tmpdir(),'ue-mcp-test-'))
const original=globalThis.fetch
const target={port:8000,instance:'approved',project:'E:/Test/Test.uproject'}
const plan={id:'tasks-demo',members:[{id:'builder',role:'worker'},{id:'qa',role:'worker'},{id:'verifier',role:'verifier'}]}
const calls=[]
let active='approved'
function tool(id){
  let result
  registerUnreal({registerTool:t=>{result=t},on:()=>{}},id)
  return result
}
try {
  writeFileSync(join(temp,'plan.json'),JSON.stringify(plan))
  Object.assign(process.env,{LAB_GUARDS:'1',PI_SWARM_TOOLS:join(temp,'tools.json'),LAB_TASK_ID:plan.id})
  delete process.env.LAB_UE_TASK
  assert.equal(tool('builder'),undefined)
  process.env.LAB_UE_TASK=JSON.stringify(target)
  process.env.LAB_TASK_ID='unrelated'
  assert.equal(tool('builder'),undefined)
  process.env.LAB_TASK_ID=plan.id
  globalThis.fetch=async (url,opts)=>{
    assert.equal(url,'http://127.0.0.1:8000/mcp')
    const {method,params}=JSON.parse(opts.body)
    let result={}
    if(method==='initialize'){
      result={protocolVersion:'2025-06-18',_meta:{'com.epicgames.unrealengine/instance':{
        instanceId:active,projectFile:target.project}}}
    }else{
      assert.equal(opts.headers['Mcp-Session-Id'],'session')
      if(params.name==='describe_tools'){
        const name=params.arguments.tool_names[0]
        const read=name==='Test.Tools.Inspect'
        result.structuredContent={tools:{[name]:{name,annotations:{accessMode:read?'read':'write',readOnlyHint:read}}}}
      }
      if(params.name==='call_tool'){
        calls.push(params.arguments.tool_name)
        const values={GetCurrentLevel:'/Game/Test/L_Test',GetAssetClass:'World',IsDirty:false}
        result.structuredContent=Object.hasOwn(values,params.arguments.tool_name)?
          {returnValue:values[params.arguments.tool_name]}:{ok:true}
      }
    }
    return Response.json({result},{headers:{'Mcp-Session-Id':'session'}})
  }
  const call=(t,method)=>t.execute('probe',{action:'call',name:'Test.Tools.'+method})
  for(const id of ['qa','verifier']){
    const t=tool(id)
    await call(t,'Inspect')
    await assert.rejects(call(t,'Edit'),/Only the builder/)
  }
  await call(tool('builder'),'Edit')
  for(const name of ['FileSystemToolset.FileSystemToolset.WriteTextFile','ShellToolset.ShellToolset.Run','editor_toolset.toolsets.python_scripting.PythonScriptingTools.execute_python']){
    await assert.rejects(tool('builder').execute('blocked',{action:'call',name}),/cannot create/)
  }
  const scoped={...target,project:join(temp,'Project.uproject'),folder:'/Game/Test',required:{L_Test:'World'}}
  process.env.LAB_UE_TASK=JSON.stringify({...scoped,project:target.project})
  await assert.rejects(tool('qa').execute('blocked',{action:'asset',name:'L_Test',args:{kind:'level'}}),/Only the builder/)
  await assert.rejects(tool('builder').execute('blocked',{action:'call',name:'EditorToolset.AssetToolset.SaveAsset',args:{assetPath:'/Game/Other/Level'}}),/Only edit/)
  const folder=join(temp,'Content','Test')
  mkdirSync(folder,{recursive:true})
  const file=join(folder,'L_Test.umap')
  const inspect=async name=>({returnValue:name.endsWith('GetAssetClass')?'World':false})
  await assert.rejects(buildAsset(scoped,inspect,'../Bad',{kind:'level'}),/bare asset/)
  await assert.rejects(audit(scoped,inspect),/Missing saved/)
  writeFileSync(file,'[Game]\nLevelName=Fake'.repeat(30))
  await assert.rejects(audit(scoped,inspect),/Invalid Unreal/)
  const header=Buffer.alloc(512)
  header.writeUInt32LE(0x9e2a83c1)
  writeFileSync(file,header)
  await assert.rejects(audit(scoped,async()=>({returnValue:'Material'})),/expected World/)
  await assert.rejects(audit(scoped,async name=>({returnValue:name.endsWith('IsDirty')?true:'World'})),/Save /)
  assert.equal((await audit(scoped,inspect)).verifiedPackages[0].bytes,512)
  assert.deepEqual(calls.splice(0),['Inspect','Inspect','Edit'])
  target.project=scoped.project
  process.env.LAB_UE_TASK=JSON.stringify({...scoped,required:{...scoped.required,BP_Mode:'Blueprint'}})
  for(const id of ['builder','qa','verifier']){
    const t=tool(id)
    const view=JSON.parse((await t.execute('snapshot',{action:'project'})).content[0].text)
    assert.equal(view.project,scoped.project)
    assert.equal(view.currentLevel,'/Game/Test/L_Test')
    assert.equal(view.assets[0].refPath,'/Game/Test/L_Test.L_Test')
    assert.equal(view.assets[0].bytes,512)
    assert.match(view.assets[1].issue,/Missing saved/)
    assert.equal(view.verifiedPackages,undefined)
    assert.deepEqual(calls.splice(0),['GetCurrentLevel','GetAssetClass','IsDirty'])
    await assert.rejects(t.execute('audit',{action:'audit'}),/Missing saved/)
    assert.deepEqual(calls.splice(0),['GetAssetClass','IsDirty'])
  }
  await assert.rejects(tool('builder').execute('bad',{action:'asset',name:'BP_Mode'}),/args.kind/)
  const none=await tool('builder').execute('lookup',{action:'list',filter:'BP_Mode'})
  assert.match(none.content[0].text,/action.*project/)
  const widget=[]
  await buildAsset(scoped,async (name,args)=>{
    widget.push(name.split('.').pop())
    if(name.endsWith('.CreateWidgetBlueprint')){
      assert.equal(args.parentClass.refPath,'/Script/UMG.UserWidget')
      writeFileSync(join(folder,'WBP_Table.uasset'),header)
    }
    if(name.endsWith('.GetAssetClass'))return {returnValue:'WBP_Table_C'}
    return {returnValue:name.endsWith('.CompileWidgetBlueprint')}
  },'WBP_Table',{kind:'blueprint',parent:'UserWidget'})
  assert.deepEqual(widget,['Exists','CreateWidgetBlueprint','CompileWidgetBlueprint','SaveAsset','GetAssetClass','IsDirty'])
  await assert.rejects(buildAsset(scoped,async name=>({returnValue:name.endsWith('.GetAssetClass')?'WBP_Table_C':false}),'WBP_Table',{kind:'blueprint',parent:'UserWidget'}),/Widget compile failed/)
  process.env.LAB_UE_TASK=JSON.stringify(target)
  active='different'
  await assert.rejects(call(tool('builder'),'Edit'),/editor or project changed/)
  assert.deepEqual(calls,[])
  console.log('Unreal task opt-in, plan isolation, session identity and worker permissions passed')
} finally {
  globalThis.fetch=original
  rmSync(temp,{recursive:true,force:true})
}
