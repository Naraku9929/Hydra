// node --experimental-transform-types tests/lab-guards.mjs
// Real disposable Git worktrees, simulated Pi tool events, no model or network calls.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,writeFileSync,rmSync,readdirSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const src=resolve('pi',readdirSync('pi').find(n=>n.startsWith('pi-swarm-')),'src')
const load=f=>import(pathToFileURL(join(src,f+'.ts')).href)
const {SwarmController}=await load('controller/controller')
const {DEFAULT_POLICY}=await load('policy')
const {buildPlan}=await load('plan')
const {Ownership,gitCheck,checkTaskSource}=await load('lab-guard')
const {Review,checkName}=await load('lab-review')
const {TurnWatch,CoordinatorWatch}=await load('lab-watch')
const {bashRefusal}=await load('guard')
const {default:memberExtension}=await load('member')
const root=mkdtempSync(join(tmpdir(),'lab checks '))
process.env.LAB_GUARDS='1'
process.env.GIT_CONFIG_NOSYSTEM='1'
process.env.GIT_CONFIG_GLOBAL=process.platform==='win32'?'NUL':'/dev/null'
for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE'])delete process.env[k]
const git=(cwd,...args)=>gitCheck(cwd,...args)
const plan=buildPlan({id:'tasks-watch',goal:'Run python -m unittest and node tests/feed-reader.cjs\nT01. Build\nT02. Design',members:[
  {id:'builder',role:'worker',brief:'T01. Fix verification in checklist.py only.'},
  {id:'ui',role:'worker',brief:'T02. [files: studio.html] Fix layout.'},
  {id:'verifier',role:'verifier',brief:'Check all landed items.'}
]}, {model:'test',provider:'local',price:{input:0,output:0}})
let controller
try{
  const source=join(root,'Tasks.md')
  assert.equal(bashRefusal('ls Content 2>/dev/null',{cwd:root}),undefined)
  assert.match(bashRefusal('ls Content 2>../wrong',{cwd:root}),/outside/)
  const saved='- [ ] Write tests'
  const meta={LAB_TASK_FILE:source, LAB_TASK_ID:plan.id, LAB_TASK_DIGEST:createHash('sha256').update(saved).digest('hex')}
  assert.throws(()=>checkTaskSource({...plan,goal:'T01. Tasks.md'},meta),/filename/)
  assert.throws(()=>checkTaskSource(plan,meta),/changed/)
  writeFileSync(source,saved)
  checkTaskSource(plan,meta)
  writeFileSync(source,'Changed')
  assert.throws(()=>checkTaskSource(plan,meta),/changed/)
  rmSync(source)
  git(root,'init','-q','-b','main')
  git(root,'config','user.name','Test')
  git(root,'config','user.email','test@example.invalid')
  git(root,'config','core.autocrlf','false')
  writeFileSync(join(root,'.gitignore'),'.pi/\n__pycache__/\n')
  writeFileSync(join(root,'test_sample.py'),'import unittest\nclass Test(unittest.TestCase):\n    def test_sum(self): self.assertEqual(2 + 2, 4)\n')
  git(root,'add','.')
  git(root,'commit','-qm','initial')
  const base=git(root,'rev-parse','HEAD')
  const dir=join(root,'.pi','proof')
  const proof=new Review(plan,dir,root,base,'main')
  const files=proof.files
  const tool=(id,kind,input)=>files.tool(root,id,'main',kind,input)
  assert.throws(()=>tool('builder','edit',{path:'studio.html'}),/belongs/)
  assert.throws(()=>tool('builder','bash',{command:'post_message hello'}),/directly as a tool/)
  assert.throws(()=>tool('builder','write',{path:'README.md'}),/outside/)
  assert.throws(()=>tool('builder','bash',{command:'echo wrong > studio.html'}),/belongs/)
  assert.throws(()=>tool('ui','write',{path:'studio.html',content:'<<<<<<< HEAD\n'}),/marker/)
  assert.throws(()=>new Ownership({...plan,members:[...plan.members,plan.members[1]]},dir),/Duplicate/)
  const loose={goal:'test',members:[{id:'x',role:'worker',brief:'General work'}]}
  new Ownership(loose,dir).check('x','first.py')
  assert.throws(()=>new Ownership(loose,dir).check('other','FIRST.py'),/belongs/)
  const stage=(name,body)=>{writeFileSync(join(root,name),body);git(root,'add',name)}
  stage('checklist.py','<<<<<<< HEAD\nsome text\n=======\nother\n>>>>>>> branch\n')
  const commit=id=>tool(id,'bash',{command:'git commit -m "task"'})
  assert.throws(()=>commit('builder'))
  stage('checklist.py','ready=True\n')
  assert.throws(()=>commit('ui'),/belongs/)
  commit('builder')
  git(root,'commit','-qm','builder')
  const a=git(root,'rev-parse','HEAD')
  const land=(id,sha,key)=>proof.post(id,'worker',root,'LANDED '+sha+' '+key,false,[])()
  assert.throws(()=>land('builder',a,'T02'),/assigned/)
  assert.throws(()=>land('builder','f'.repeat(40),'T01'),/HEAD/)
  land('builder',a,'T01')
  const checkpoints=new Review({...plan,goal:'T01. Build\nT02. Rules',members:[{
    id:'builder',role:'worker',brief:'T01. [files: checklist.py] Build\nT02. [files: rules.py] Rules'
  }]},dir,root,base,'main')
  const claim=task=>checkpoints.post('builder','worker',root,'LANDED '+a+' '+task,false,[])()
  assert.throws(()=>claim('T02'),/no owned file/)
  claim('T01')
  checkpoints.post('builder','worker',root,'BLOCKED Watchdog timeout',false,[])()
  assert.deepEqual(checkpoints.progress().pending,[['T02','builder']])
  assert.equal(checkpoints.progress().confirmed.get('T01'),a)
  assert.throws(()=>proof.audit(a),/Missing/)
  stage('studio.html','<main>OK</main>\n')
  commit('ui')
  git(root,'commit','-qm','ui')
  const b=git(root,'rev-parse','HEAD')
  land('ui',b,'T02')
  const pass=()=>proof.post('verifier','verifier',root,'PASS '+b,true,['coordinator'],b)()
  assert.throws(pass,/test/)
  assert.equal(checkName('echo ok && python -m unittest'),undefined)
  const check=(command,text,isError=false)=>{
    proof.observe(root,{type:'tool_execution_start',toolCallId:'1',toolName:'bash',args:{command}})
    proof.observe(root,{type:'tool_execution_end',toolCallId:'1',toolName:'bash',isError,result:{content:[{type:'text',text}]}})
  }
  check('python -m unittest','Ran 0 tests in 0s\nOK')
  assert.throws(pass,/test/)
  const runPython=()=>{
    const result=spawnSync('python',['-B','-m','unittest'],{cwd:root,encoding:'utf8'})
    assert.equal(result.status,0,result.stderr)
    check('python -B -m unittest',result.stderr)
  }
  runPython()
  assert.throws(pass,/feed-reader/)
  check('node tests/feed-reader.cjs','ok')
  const assetDir=join(root,'.pi','Content','Demo')
  mkdirSync(assetDir,{recursive:true})
  const map=join(assetDir,'L_Test.umap')
  proof.editor={project:join(root,'.pi','Demo.uproject'),folder:'/Game/Demo',required:{L_Test:'World'}}
  writeFileSync(map,'[Game]\nLevelName=Bad')
  assert.throws(pass,/action audit/)
  const audit=(isError=false)=>{
    proof.observe(root,{type:'tool_execution_start',toolCallId:'u',toolName:'ue_mcp',args:{action:'audit'}})
    proof.observe(root,{type:'tool_execution_end',toolCallId:'u',toolName:'ue_mcp',isError})
  }
  audit(true)
  assert.throws(pass,/action audit/)
  const header=Buffer.alloc(512)
  header.writeUInt32LE(0x9e2a83c1)
  writeFileSync(map,header)
  audit()
  pass()
  assert.equal(proof.finish(),b)
  writeFileSync(map,Buffer.concat([header,header]))
  assert.throws(()=>proof.finish(),/packages changed/)
  proof.editor=undefined
  check('node tests/feed-reader.cjs','failed',true)
  assert.throws(()=>proof.finish(),/PASS/)
  runPython()
  check('node tests/feed-reader.cjs','ok')
  pass()
  proof.post('verifier','verifier',root,'BLOCKED stale result',false,[])()
  assert.throws(()=>proof.finish(),/PASS/)
  assert.throws(pass,/test/)
  runPython()
  check('node tests/feed-reader.cjs','ok')
  assert.throws(pass,/Missing/)
  // A good last commit cannot hide an earlier edit to someone else's file.
  stage('checklist.py','ready=False\n')
  git(root,'commit','-qm','out of scope')
  stage('studio.html','<main>Updated</main>\n')
  git(root,'commit','-qm','UI')
  const c=git(root,'rev-parse','HEAD')
  land('ui',c,'T02')
  proof.landed.set('T01',a)
  assert.throws(()=>proof.audit(c),/belongs/)
  console.log('Ownership, conflicts, Git ancestry, stale/failed/empty verifier results passed')

  const coord=new CoordinatorWatch()
  coord.begin(0)
  assert.match(coord.before('bash',{command:'echo "SWARM_TRIAGE"'}),/shell/)
  coord.begin(0)
  const poll={command:"tail -1 .pi/swarms/run/board.jsonl"}
  assert.equal(coord.before('bash',poll),undefined)
  assert.equal(coord.before('bash',poll),undefined)
  assert.match(coord.before('bash',poll),/Repeated/)
  coord.begin(0)
  assert.equal(coord.before('bash',poll),undefined)
  assert.match(coord.after([{isError:true},{isError:true},{isError:true}],1),/failed/)
  coord.begin(0)
  for(let i=0;i<11;i++) assert.equal(coord.after([{isError:false}],i),undefined)
  assert.match(coord.after([{isError:false}],12),/limit/)
  coord.begin(0)
  assert.match(coord.after([{isError:false}],300000),/limit/)
  console.log('Coordinator echo, repeated poll, error, step and duration limits passed')
  const watch=new TurnWatch()
  watch.begin(0)
  watch.event({type:'tool_execution_start',toolCallId:'42',toolName:'bash',args:{command:'python -B -m unittest -v'}},0)
  assert.equal(watch.decide(125000,true),undefined)
  watch.event({type:'tool_execution_end',toolCallId:'42',toolName:'bash'})
  assert.equal(watch.decide(125000,true),'rotate')
  watch.begin(0)
  watch.event({type:'tool_execution_start',toolCallId:'slow',toolName:'bash',args:{command:'find .'}},1000)
  watch.event({type:'tool_execution_start',toolCallId:'fast',toolName:'ls'},1500)
  watch.event({type:'tool_execution_end',toolCallId:'fast',toolName:'ls'},1600)
  assert.equal(watch.decide(25999,false),undefined)
  assert.equal(watch.decide(26000,false),'blocked')
  assert.match(watch.pause,/bash exceeded its 20s/)
  assert.equal(watch.decide(27000,false),undefined)
  watch.resume()
  watch.begin(0)
  watch.event({type:'tool_execution_start',toolCallId:'ue',toolName:'ue_mcp'},0)
  assert.equal(watch.decide(179999,true),undefined)
  assert.equal(watch.decide(180000,false),'blocked')
  assert.match(watch.pause,/Inspect the project/)
  controller=new SwarmController({cwd:root,plan,policy:{...DEFAULT_POLICY,maxActiveTurns:1},monitorIntervalMs:60000})
  const wakes=[],aborts=[]
  controller.spawnChild=async m=>{
    m.child={prompt:async()=>{wakes.push(m.plan.id);return {}},abort:async()=>aborts.push(m.plan.id),stop:async()=>{},stats:async()=>{throw Error('no model')}}
  }
  process.env.LAB_BOARD_INBOX=join(root,'.pi','notes')
  await controller.start()
  const inbox=join(process.env.LAB_BOARD_INBOX,controller.runId)
  mkdirSync(inbox,{recursive:true})
  delete process.env.LAB_BOARD_INBOX
  const worker=controller.members.get('builder')
  const ui=controller.members.get('ui')
  // Load the actual child extension on the approved plan, with no running model.
  const before=process.cwd()
  const env={...process.env}
  const hooks={}
  try {
    process.chdir(worker.cwd)
    Object.assign(process.env,{PI_SWARM_MEMBER:'builder',PI_SWARM_SOCKET:controller.server.path,
      PI_SWARM_TOOLS:join(controller.runDir,'tools.json'),PI_SWARM_OWN_BRANCH:worker.worktree.branch,
      PI_SWARM_TEAM_BRANCH:controller.branch})
    memberExtension({on:(k,fn)=>hooks[k]=fn,registerTool:()=>{}})
    assert.equal(hooks.tool_call({toolName:'write',input:{path:'studio.html',content:'wrong'}}).block,true)
    assert.equal(hooks.tool_call({toolName:'edit',input:{path:'checklist.py',newText:'pass'}}),undefined)
    assert.equal(hooks.tool_call({toolName:'bash',input:{command:'git add studio.html'}}).block,true)
    process.env.LAB_UE_TASK='{}'
    const shell=command=>hooks.tool_call({toolName:'bash',input:{command}})
    for(const cmd of ['find / -name "Example.uproject" 2>/dev/null | head -5',
        'find . -name "*.uproject"','find /mnt','find "$TMPDIR"','find ~','find ..',
        'find /e','ls -R /','cd D:/Projects/Example','rg --files E:/','grep -R foo /',
        'command find "$HOME"','echo $(find /)','env find /','timeout 5 find /',
        'Get-ChildItem -Recurse "C:\\Users"','du -a //server/share','tree /']) {
      assert.match(shell(cmd)?.reason??'',/ue_mcp/,cmd)
    }
    for(const toolName of ['find','grep','ls']){
      assert.ok(hooks.tool_call({toolName,input:{path:'..'}}).block)
      assert.equal(hooks.tool_call({toolName,input:{path:'.'}}),undefined)
    }
    for(const [command,timeout,expected] of [['find . -name "*.py"',undefined,20],
        ['rg --files',999,20],['git status',undefined,60],['git status',2,2],
        ['python -B -m unittest -v test_sabacc',999,240],['node tests/feed-reader.cjs',undefined,240]]){
      const input={command,timeout}
      assert.equal(hooks.tool_call({toolName:'bash',input}),undefined,command)
      assert.equal(input.timeout,expected,command)
    }
    console.log('Worker deadlines, stalled search replay, local searches and test budgets passed')
    // Exercise Pi's actual argument validation and shell backend. Windows sandboxes
    // can deny Git Bash's shared memory, so use PowerShell as the test shell there.
    const {runToolCall}=await import('../pi/node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js')
    const {createBashTool}=await import('../pi/node_modules/@earendil-works/pi-coding-agent/dist/core/tools/bash.js')
    const invoke=(tool,args)=>runToolCall({type:'toolCall',id:'native',name:'bash',arguments:args},{
      context:{messages:[],tools:[tool]},
      beforeToolCall:({args})=>hooks.tool_call({toolName:'bash',toolCallId:'native',input:args})
    })
    let actualTimeout
    const capture=createBashTool(worker.cwd,{operations:{exec:async(_,__,opts)=>{
      actualTimeout=opts.timeout
      return {exitCode:0}
    }}})
    await invoke(capture,{command:'find / -name "Example.uproject" 2>/dev/null | head -5'})
    assert.equal(actualTimeout,undefined)
    await invoke(capture,{command:'find .'})
    assert.equal(actualTimeout,20)
    const windows=process.platform==='win32'
    const native=createBashTool(worker.cwd,windows?{shellPath:join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')}:{})
    const started=performance.now()
    const timed=await invoke(native,{command:windows?'Start-Sleep -Seconds 12':'sleep 12',timeout:1})
    assert.ok(timed.isError)
    assert.match(timed.result.content[0].text,/timed out after 1 seconds/)
    assert.ok(performance.now()-started<10000,'Shell still running past its deadline')
    console.log('Pi native execution received the default timeout and stopped a sleeping process')
  } finally {
    process.chdir(before)
    for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k]
    Object.assign(process.env,env)
  }
  await assert.rejects(controller.handle('builder',{op:'post',draft:{text:'LANDED '+c+' T02',to:['coordinator']}}),/assigned/)
  assert.ok(!controller.board.entries.some(e=>e.text.startsWith('LANDED')))
  const event=(m,cmd,failed=false)=>{
    controller.onEvent(m,{type:'tool_execution_start',toolName:'bash',toolCallId:'t',args:{command:cmd}})
    controller.onEvent(m,{type:'tool_execution_end',toolName:'bash',toolCallId:'t',isError:failed})
    controller.onEvent(m,{type:'turn_end'})
  }
  assert.deepEqual(wakes,['builder'])
  for(let n=0;n<12;n++)event(worker,'read '+n)
  assert.deepEqual(aborts,['builder'])
  await controller.onSettled(worker,true)
  assert.equal(wakes[1],'ui')
  assert.ok(controller.queue.includes('builder'))
  event(ui,'git rebase main',true)
  event(ui,'git status')
  event(ui,'git rebase main',true)
  assert.equal(aborts[1],'ui')
  assert.ok(controller.board.entries.some(e=>e.text.startsWith('BLOCKED Watchdog')&&e.to.includes('coordinator')))
  await controller.onSettled(ui,true)
  controller.opts.policy.keepGoing=false
  const sendNote=(owner,resume)=>{
    writeFileSync(join(inbox,'a'.repeat(24)+'.json'),JSON.stringify({key:'T02',owner,resume,text:'Check layout @builder'}))
  }
  const beforeNotes=controller.board.entries.length
  sendNote('builder',true)
  controller.receiveNotes(inbox)
  assert.equal(controller.board.entries.length,beforeNotes)
  sendNote('ui',false)
  for(let i=0;i<60&&controller.board.entries.length===beforeNotes;i++)
    await new Promise(resolve=>setTimeout(resolve,50))
  assert.equal(controller.watches.get('ui').held,true)
  const sticky=controller.board.entries.at(-1)
  assert.equal(sticky.from,'user')
  assert.deepEqual(sticky.to,['ui'])
  assert.match(sticky.text,/^Post-it T02 - Check layout/)
  assert.ok(!sticky.text.includes('@builder'))
  sendNote('ui',true)
  controller.receiveNotes(inbox)
  assert.equal(controller.watches.get('ui').held,false)
  assert.ok(controller.queue.includes('ui'))
  controller.watches.get('ui').held=true
  controller.post({to:['ui'],text:'Inspect the conflict and report it without retrying.'})
  assert.equal(controller.watches.get('ui').held,false)
  assert.ok(controller.queue.includes('ui'))
  console.log('Single-slot rotation, retry pause, task note delivery, coordinator notification and resume passed')
  await controller.stop('End scheduling fixture')

  // Exercise a successful run with real worktrees and test output. Only Pi conversations
  // are simulated. Advance the disposable team ref locally without invoking a transport.
  const success={...plan,id:'tasks-complete',goal:'Run python -m unittest\nT01. Fix verification',
    members:plan.members.filter(m=>m.id!=='ui')}
  const spawn=controller.spawnChild
  controller=new SwarmController({cwd:root,plan:success,policy:{...DEFAULT_POLICY,maxActiveTurns:1,keepGoing:true},
    monitorIntervalMs:60000,finishGraceMs:0})
  controller.spawnChild=spawn
  await controller.start()
  const stalled=controller.members.get('builder')
  const waiting=controller.members.get('verifier')
  writeFileSync(join(stalled.cwd,'checklist.py'),'saved=True\n')
  git(stalled.cwd,'add','checklist.py')
  await controller.handle('builder',{op:'read'})
  const priorAborts=aborts.length
  const originalClock=controller.clock
  controller.onEvent(stalled,{type:'tool_execution_start',toolName:'bash',toolCallId:'hung',args:{command:'find .'}})
  controller.clock=()=>originalClock()+26000
  controller.checkTurn(stalled)
  controller.checkTurn(stalled)
  controller.clock=originalClock
  assert.equal(aborts.length,priorAborts+1)
  assert.match(controller.board.entries.at(-1).text,/BLOCKED Watchdog.*bash exceeded/)
  await controller.onSettled(stalled,true)
  await controller.handle('verifier',{op:'read'})
  await controller.onSettled(waiting,false)
  assert.equal(controller.watches.get('builder').held,true)
  assert.equal(controller.coordinatorBusy,true,'The blocked post should wake the coordinator')
  controller.coordinatorStalled('Repeated bash call without yielding.')
  controller.setCoordinatorBusy(false)
  assert.equal(controller.watches.get('builder').held,false,JSON.stringify(controller.board.entries.slice(-2)))
  assert.equal(wakes.at(-1),'builder')
  assert.deepEqual(controller.board.entries.at(-1).to,['builder'])
  assert.match(controller.board.entries.at(-1).text,/Staged work is uncommitted/)
  assert.equal(controller.review.landed.size,0)
  const tick=Date.now()
  for(let i=1;i<=2;i++){
    await controller.handle('builder',{op:'read'})
    await controller.onSettled(stalled,false)
    controller.timedNudges(tick+65000*i)
  }
  assert.ok(controller.recoveryPaused)
  assert.equal(controller.board.entries.filter(e=>e.text.startsWith('Recovery ')).length,2)
  const posts=controller.board.entries.length
  controller.timedNudges(tick+65000*3)
  assert.equal(controller.board.entries.length,posts)
  assert.equal(git(stalled.cwd,'diff','--cached','--name-only'),'checklist.py')
  assert.equal(controller.review.tip(),controller.review.base)
  controller.nudge('builder')
  assert.equal(controller.recoveryPaused,false)
  await controller.stop('Recovery test ended')
  console.log('Parked builder recovery, bounded retries, manual resume and staged work preservation passed')
  controller=new SwarmController({cwd:root,plan:success,policy:{...DEFAULT_POLICY,maxActiveTurns:1},
    monitorIntervalMs:60000,finishGraceMs:0})
  controller.spawnChild=spawn
  await controller.start()
  const builder=controller.members.get('builder')
  const verifier=controller.members.get('verifier')
  const start=git(root,'rev-parse','HEAD')
  const post=(who,text,kind='message',tested)=>controller.handle(who,{op:'post',tested,draft:{text,kind,to:['coordinator']}})
  await controller.handle('builder',{op:'read'})
  writeFileSync(join(builder.cwd,'checklist.py'),'ready=True\n')
  git(builder.cwd,'add','checklist.py')
  git(builder.cwd,'commit','-qm','implement')
  const tip=git(builder.cwd,'rev-parse','HEAD')
  const report='LANDED '+tip+' T01'
  assert.throws(()=>controller.post({to:['builder'],text:'T01 is already LANDED!'}),/Unconfirmed/)
  await assert.rejects(post('builder','T01 deck tests LANDed!'),/Unconfirmed/)
  assert.match(controller.teamProgress(),/Outstanding: T01/)
  await assert.rejects(post('builder',report),/not on swarm\//)
  controller.review.files.tool(builder.cwd,'builder',controller.branch,'bash',{command:'git push . HEAD:'+controller.branch})
  git(root,'update-ref','refs/heads/'+controller.branch,tip,start)
  await post('builder',report)
  const progress=()=>JSON.parse(readFileSync(join(controller.runDir,'progress.json'),'utf8'))
  assert.deepEqual(progress(),{head:tip,confirmed:{T01:tip},passed:false})
  assert.match(controller.teamProgress(),/Confirmed: T01=/)
  assert.match(controller.teamProgress(),/Current verifier PASS: no/)
  await controller.onSettled(builder,false)
  for(let n=0;n<200 && wakes.at(-1)!=='verifier';n++)await new Promise(resolve=>setTimeout(resolve,50))
  assert.equal(git(verifier.cwd,'rev-parse','HEAD'),tip)
  await controller.handle('verifier',{op:'read'})
  await assert.rejects(post('verifier','PASS '+tip,'result',tip),/test/)
  controller.onEvent(verifier,{type:'tool_execution_start',toolCallId:'test',toolName:'bash',args:{command:'python -B -m unittest'}})
  const actual=spawnSync('python',['-B','-m','unittest'],{cwd:verifier.cwd,encoding:'utf8'})
  assert.equal(actual.status,0,actual.stderr)
  controller.onEvent(verifier,{type:'tool_execution_end',toolCallId:'test',toolName:'bash',isError:false,
    result:{content:[{type:'text',text:actual.stderr}]}})
  await post('verifier','PASS '+tip,'result',tip)
  assert.match(controller.teamProgress(),/Current verifier PASS: yes/)
  assert.equal(progress().passed,true)
  await controller.onSettled(verifier,false)
  const result=await controller.finish('Tested isolated run')
  assert.equal(result.outcome,'done',result.refused)
  assert.equal(result.branch.commit,tip)
  assert.equal(git(root,'rev-parse','HEAD'),start)
  console.log('Controller rejected a private commit, accepted a verified team tip and preserved main')
}finally{
  if(controller?.phase==='running'||controller?.phase==='stalled')await controller.stop('End of isolated fixture')
  rmSync(root,{force:true,recursive:true,maxRetries:3})
}
