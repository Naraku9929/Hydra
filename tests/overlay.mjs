// Run with node --experimental-strip-types tests/overlay.mjs on Node 22.19+.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import characters from '../Swarmstead/cast.js'

const ext=resolve('pi',readdirSync('pi').find(x=>x.startsWith('pi-swarm-')),'src')
const mod=file=>import(pathToFileURL(join(ext,file)).href)
const {loadPolicy}=await mod('policy.ts')
const {loadPrompts,memberSystemPrompt,section}=await mod('prompts.ts')
const policy=loadPolicy(process.cwd(),assert.fail,resolve('tests/nonexistent'))
assert.equal(policy.maxActiveTurns,1)
assert.equal(policy.keepGoing,true)
assert.deepEqual(policy.board.wake,['mention'])
assert.equal(policy.merge,'user')
const prompts=loadPrompts(process.cwd(),{PI_SWARM_MD:resolve('.pi/SWARM.md')})
const vars={id:'dev',n:3,others:'qa',goal:'test',workspace:'own',branch:'swarm/check/main',brief:'verify',verifier:'qa',coordinator:'coordinator',finish:'finish',finish_now:'finish now'}
for(const role of ['worker','coordinator','verifier']){
  const text=memberSystemPrompt(prompts,role,{...vars,role})
  assert.ok(text.includes(vars.branch))
  if(role==='worker')assert.ok(text.includes('git push . HEAD:'+vars.branch))
}
for(const key of ['wake','wake: coordinator','keep-going'])assert.ok(section(prompts,key,vars))
const plan=JSON.parse(readFileSync('.pi/example.json','utf8'))
const cast=characters.roster([{role:'coordinator',id:'coordinator'},...plan.members])
assert.equal(new Set(cast.map(x=>x.name)).size,cast.length)
assert.equal(cast[1].name,'Pip')
assert.equal(cast[2].name,'Fern')
console.log('Overlay, policy, worker briefs and role mapping passed')
