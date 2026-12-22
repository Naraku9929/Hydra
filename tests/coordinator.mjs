// Run the Pi extension hooks with an offline fake session. No model, editor or user run is started.
import assert from 'node:assert/strict'
import {mock} from 'node:test'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const src=resolve('pi',readdirSync('pi').find(n=>n.startsWith('pi-swarm-')),'src')
const {createSwarmExtension}=await import(pathToFileURL(join(src,'index.ts')).href)
const cwd=mkdtempSync(join(tmpdir(),'swarm-coordinator-'))
const handlers={}, commands={}, actions=[], warnings=[]
let aborted=0
const ctx={
  cwd,hasUI:false,mode:'rpc',abort:()=>aborted++,sessionManager:{getEntries:()=>[]},
  model:{id:'test',provider:'local',contextWindow:32768,maxTokens:2048,cost:{input:0,output:0}},
  ui:{select:async(_,choices)=>choices[0],notify:s=>warnings.push(s),setStatus(){},setWidget(){}}
}
const pi={
  on:(name,fn)=>handlers[name]=fn,registerCommand:(name,opts)=>commands[name]=opts.handler,
  registerShortcut(){},registerTool(){},registerMessageRenderer(){},registerEntryRenderer(){},
  getActiveTools:()=>[],setActiveTools(){},sendMessage(){},sendUserMessage(){},appendEntry(){}
}
const factory=({plan})=>({
  runId:'test-run',snapshot:()=>({phase:'running',plan,posts:[]}),subscribe:()=>()=>{},
  start:async()=>{},recordCoordinatorUsage(){},hasWaitingMember:()=>false,
  setCoordinatorBusy:busy=>actions.push(busy),coordinatorStalled:why=>actions.push(why)
})
try{
  process.env.LAB_GUARDS='1'
  execFileSync('git',['init','-q'],{cwd})
  execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','commit','--allow-empty','-qm','fixture'],{cwd})
  writeFileSync(join(cwd,'plan.json'),JSON.stringify({id:'tasks-test',goal:'Test recovery',members:[
    {id:'builder',role:'worker',brief:'T01. Build a game',workspace:'worktree'},
    {id:'verifier',role:'verifier',brief:'Verify',workspace:'readonly'}
  ]}))
  createSwarmExtension(factory)(pi)
  handlers.session_start({},ctx)
  const shell=command=>handlers.tool_call({toolName:'bash',input:{command}},ctx)
  assert.equal(shell('echo "SWARM_TRIAGE"'),undefined)
  assert.equal(shell('find /'),undefined)
  await commands.swarm('plan plan.json',ctx)
  assert.ok(actions.length,warnings.join(' '))
  const start=()=>handlers.agent_start({},ctx)
  const end=()=>handlers.agent_settled({},ctx)
  start()
  const stop=shell('echo "SWARM_TRIAGE"')
  assert.ok(stop.block && stop.terminate)
  end()
  assert.match(actions.at(-2),/shell/)
  assert.equal(actions.at(-1),false)
  start()
  assert.equal(shell('git status'),undefined)
  assert.equal(shell('git status'),undefined)
  assert.ok(shell('git status').terminate)
  end()
  assert.match(actions.at(-2),/Repeated/)
  start()
  for(let n=0;n<12;n++){
    assert.equal(shell('git log -'+(n+1)),undefined)
    handlers.turn_end({toolResults:[{content:[],isError:false}]},ctx)
  }
  end()
  assert.equal(aborted,1)
  assert.match(actions.at(-2),/limit/)
  assert.equal(actions.at(-1),false)
  mock.timers.enable({apis:['setTimeout']})
  start()
  assert.ok(shell('find / -name "*.uproject"').block)
  const input={command:'git status',timeout:3600}
  handlers.tool_call({toolName:'bash',input},ctx)
  assert.equal(input.timeout,60)
  handlers.tool_execution_start({toolName:'ls',toolCallId:'fast',args:{}},ctx)
  handlers.tool_execution_end({toolCallId:'fast'})
  handlers.tool_execution_start({toolName:'bash',toolCallId:'slow',args:input},ctx)
  mock.timers.tick(64999)
  assert.equal(aborted,1)
  mock.timers.tick(1)
  assert.equal(aborted,2)
  end()
  assert.match(actions.at(-2),/bash exceeded/)
  start()
  handlers.tool_execution_start({toolName:'grep',toolCallId:'old',args:{}},ctx)
  end()
  start()
  mock.timers.tick(70000)
  assert.equal(aborted,2)
  end()
  mock.timers.reset()
  console.log('Pi coordinator hooks stopped the overnight echo and polling loops with no waiting workers')
} finally {
  rmSync(cwd,{force:true,recursive:true,maxRetries:3})
}
