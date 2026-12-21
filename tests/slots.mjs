import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import hook, {annotated, excerpt, fitRequest} from '../slot-hook.ts'
import routing from '../Swarmstead/routing.js'
import characters from '../Swarmstead/cast.js'

const dir=mkdtempSync(join(tmpdir(),'swarm board '))
const file=join(dir,'Pinboard.json')
const config={slots:3,auto:[2,3],assignments:{Pip:1,'@builder':3}}
const pip=characters.roster([{id:'builder',role:'worker'}])[0]
const originalFetch=globalThis.fetch
const warnings=[]
function handler(cfg){
  let send
  process.env.LAB_SLOT_CONFIG=JSON.stringify(cfg)
  hook({on(name,fn){assert.equal(name,'before_provider_request');send=fn}})
  return payload=>send({payload},{ui:{notify(msg){warnings.push(msg)}}})
}
function save(pins){
  writeFileSync(file,JSON.stringify({format:'swarmstead-pins-v1',pins}))
}
try{
  Object.assign(process.env,{LAB_PINBOARD:file,PI_SWARM_MEMBER:'builder',LAB_CHARACTER:pip.name,LAB_MODEL_PORT:'12345'})
  assert.deepEqual(routing.options(config,pip),[3])
  assert.deepEqual(routing.options(config,{name:'Pip',id:'dev'}),[1])
  const payload={messages:[{role:'user',content:[{type:'text',text:'original'}]},
    {role:'assistant',content:'calling'},{role:'tool',content:'test output'}]}
  const original=structuredClone(payload)
  save([{to:'Everyone',text:'Public'},{to:'Pip',text:'Personal'},
        {to:'@builder',text:'By ID'},{to:'Rowan',text:'Other'}])
  const send=handler(config)
  let body=await send(payload)
  assert.equal(body.id_slot,2)
  const notes=body.messages[0].content[0].text
  for(const s of ['Public','Personal','By ID'])assert.ok(notes.includes(s))
  assert.ok(!notes.includes('Other'))
  assert.deepEqual(payload,original)
  assert.deepEqual(body.messages.slice(1),original.messages.slice(1))
  save([{to:'Pip',text:'Revised'}])
  body=await send(payload)
  assert.match(body.messages[0].content[0].text,/Revised/)
  assert.doesNotMatch(body.messages[0].content[0].text,/Personal/)
  assert.match(annotated([{role:'user',content:'prompt'}],['note'])[0].content,/prompt/)
  writeFileSync(file,'{')
  assert.deepEqual((await send(payload)).messages,payload.messages)
  assert.equal((await send(payload)).id_slot,2)
  assert.equal(warnings.length,1)
  save([])
  const auto=handler({...config,assignments:{}})
  globalThis.fetch=async url=>{
    assert.equal(url,'http://127.0.0.1:12345/slots')
    return {ok:true,json:async()=>[{id:0,is_processing:false},{id:1,is_processing:true},{id:2,is_processing:false}]}
  }
  assert.equal((await auto(payload)).id_slot,2)
  globalThis.fetch=async()=>{throw Error('unavailable')}
  assert.equal((await auto(payload)).id_slot,1)
  const unrestricted=handler({...config,assignments:{},auto:[1,2,3]})
  assert.deepEqual(await unrestricted(payload),payload)
  const huge='session start\n'+'event '.repeat(8300)+'\nFAILED at line 51'
  const limited=excerpt(huge,6000)
  assert.ok(limited.length<=6000 && limited.startsWith('session start') && limited.endsWith('FAILED at line 51'))
  const full={...payload,messages:[...payload.messages.slice(0,2),{role:'tool',tool_call_id:'call-1',content:huge}]}
  const count=b=>Math.ceil(b.messages.at(-1).content.length/3)+2100
  const reduced=await fitRequest(full,16384,count)
  assert.deepEqual(reduced.messages.slice(0,2),full.messages.slice(0,2))
  assert.equal(reduced.messages.at(-1).tool_call_id,'call-1')
  assert.equal(reduced.messages.at(-1).content,limited)
  assert.equal(full.messages.at(-1).content,huge)
  assert.equal(await fitRequest(full,32768,count),full)
  process.env.LAB_SLOT_CONTEXT='32768'
  const hooks={}
  hook({on:(name,fn)=>hooks[name]=fn})
  const clipped=hooks.tool_result({toolName:'bash',content:[{type:'text',text:huge}]})
  assert.equal(clipped.content[0].text,limited)
  assert.equal(hooks.tool_result({toolName:'bash',content:[{type:'text',text:'OK'}]}),undefined)
  console.log('Long shell output and per-slot context preflight passed')
  console.log('Assignments, Auto reservations, live pin updates and invalid board recovery passed')
}finally{
  globalThis.fetch=originalFetch
  rmSync(dir,{recursive:true,force:true})
}
