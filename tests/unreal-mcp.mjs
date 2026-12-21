// Offline regression test for the scoped Unreal tool. All editor responses are fixtures.
import assert from 'node:assert/strict'
import {mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const src=resolve('pi',readdirSync('pi').find(n=>n.startsWith('pi-swarm-')),'src')
const {registerUnreal}=await import(pathToFileURL(join(src,'lab-unreal.ts')).href)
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
        result.structuredContent={ok:true}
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
  active='different'
  await assert.rejects(call(tool('builder'),'Edit'),/editor or project changed/)
  assert.deepEqual(calls,['Inspect','Inspect','Edit'])
  console.log('Unreal task opt-in, plan isolation, session identity and worker permissions passed')
} finally {
  globalThis.fetch=original
  rmSync(temp,{recursive:true,force:true})
}
