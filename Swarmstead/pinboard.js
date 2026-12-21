// Only the launcher's loopback server can accept changes. Saved feeds replay offline.
const taskBoard=(()=>{
  const get=id=>document.getElementById(id)
  let slots=[], closed=false, planning=false, version=null, target=null, agents=[]
  const dialog=get('composer'), input=get('pinText')
  function refresh(){
    const editable=!closed && !!version
    get('tools').hidden=!editable
    get('emptyBoard').hidden=!planning || !!get('drafts').children.length
    for(const b of get('pins').querySelectorAll('.attach')){
      b.hidden=!editable || ['Stopped','Verified','Conflict'].includes(b.closest('.sheet').dataset.state)
    }
    get('pinHint').textContent=closed?'Run history · Open the task pinboard in Run.cmd to plan more work.':
      !editable?'Read-only view · Use Run.cmd to open the editable task pinboard.':
      planning?'Tasks and their Post-its save to Tasks.md. Choose Run Tasks to review assignments and start.':
      'Post-its go to the assigned worker. New tasks go into Tasks.md for the next run.'
  }
  function options(){
    get('pinTo').replaceChildren(new Option('Everyone','Everyone'))
    for(const p of agents)get('pinTo').add(new Option(p.name+' · @'+p.id,'@'+p.id))
  }
  function count(){
    get('pinSize').textContent=input.value.length+' / '+input.maxLength
    get('pinSave').disabled=!input.value.trim()
  }
  function compose(kind,card){
    if(!version||closed)return
    const live=kind==='note', task=kind==='task', pin=kind==='pin'
    target={kind,version,key:card?.key,owner:card?.person?.id}
    get('pinForm').reset()
    get('formTitle').textContent=task?'Add task':pin?'Add shared note':'Add Post-it'
    get('targetInfo').textContent=card?card.key+' · '+card.person.name+' · '+card.title:''
    get('recipient').hidden=!pin
    get('wake').hidden=!live
    get('entryLabel').textContent=task?'Task description':pin?'Shared note':'Note for '+card.person.name
    input.maxLength=task?1000:500
    input.placeholder=task?'[files: example.py] Describe the work and how to check it.':'What should the worker know?'
    get('formHint').textContent=task?'Saved as an open task in Tasks.md. Review the proposed worker before the next run.':
      pin?'Stays on the shared pinboard across runs until removed in Swarm Control.':
      live?'Posted to this worker on the swarm board for this run. The team can see it.':'Saved with this task in Tasks.md and included in the next brief.'
    get('pinSave').textContent=task?'Add task':live?'Send Post-it':pin?'Pin note':'Save Post-it'
    get('formError').textContent=get('pinResult').textContent=''
    count()
    dialog.showModal()
    input.focus()
  }
  input.oninput=count
  get('addTask').onclick=()=>compose('task')
  get('addPin').onclick=()=>compose('pin')
  get('cancelPin').onclick=()=>dialog.close()
  get('pinForm').onsubmit=async event=>{
    event.preventDefault()
    if(closed||!target||!input.value.trim())return
    const action=target
    get('pinSave').disabled=input.disabled=true
    try{
      const response=await fetch('save',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...action,text:input.value.trim(),to:get('pinTo').value,resume:get('resume').checked})})
      const data=await response.json()
      if(!response.ok)throw Error(data.error||'Unable to save.')
      if(data.version){version=data.version;drawDrafts(data.rows)}
      if(action===target)dialog.close()
      get('pinResult').textContent=data.message
    }catch(error){
      get('formError').textContent=error instanceof TypeError?'Could not reach the board. Check the launcher window.':error.message
    }finally{input.disabled=false;count()}
  }
  const local=location.hostname==='127.0.0.1'
  let request=0
  function readState(){
    const latest=++request
    document.querySelector('footer a').href='UE59-Documentation.html'
    fetch('state').then(r=>r.json()).then(data=>{
      if(request!==latest||closed)return
      if(data.error)throw Error(data.error)
      version=data.version
      planning=data.planning
      drawDrafts(data.rows)
    }).catch(err=>{get('pinResult').textContent=err.message})
  }

  function fold(label,child){
    const details=el('details')
    details.append(el('summary','',label),child)
    return details
  }
  function sticky(card,author,text,t,tone=''){
    if(!card||!text)return
    const slip=el('div','slip'), header=el('div','slipHeader',author)
    slip.dataset.tone=tone
    if(t!=null)header.append(el('time','',format(t)))
    slip.append(header)
    if(text.length>260)slip.append(text.slice(0,235)+'…',fold('Full update',el('p','',text)))
    else slip.append(text)
    card.notes.prepend(slip)
    if(card.notes.childElementCount>2){
      card.history.prepend(card.notes.lastChild)
      card.older.hidden=false
      card.older.firstChild.textContent='Earlier notes ('+card.history.childElementCount+')'
    }
  }
  function sheet(item,person,draft){
    const [brief,...posts]=item.title.split(' [Post-it] ')
    const files=brief.match(/\[files?:\s*([^\]]+)\]/i)
    const description=brief.replace(/\[files?:\s*[^\]]+\]/i,'').trim()||brief
    const title=description.match(/^(.{1,125}?[.!?])(?:\s|$)/)?.[1]||
      (description.length>125?description.slice(0,120)+'…':description)
    const row=el('article','sheet'), top=el('div','sheetTop'), tag=el('span','tag',item.state)
    row.dataset.state=item.state
    row.dataset.key=item.key
    top.append(el('span','index',item.key),tag)
    row.append(top)
    if(files)row.append(el('p','files',files[1]))
    row.append(el('h3','',title))
    if(title!==description)row.append(fold('Full brief',el('p','',description)))
    const notes=el('div'), history=el('div'), older=fold('',history), foot=el('div','sheetFoot')
    older.hidden=true
    row.append(notes,older,foot)
    const card={...item,row,person,title,tag,notes,history,older}
    for(const post of posts)sticky(card,'You · Brief',post)
    if(person){
      const who=el(draft?'span':'button','assignee'), attach=el('button','attach','+ Post-it')
      who.append(Pixels.portrait(person.style),person.name)
      who.title='@'+person.id
      if(!draft)who.onclick=()=>filter(selected===item.owner?-1:item.owner)
      attach.setAttribute('aria-label','Add Post-it to '+item.key+' for '+person.name)
      attach.onclick=()=>compose(draft?'draft-note':'note',card)
      foot.append(who,attach)
    }else foot.append('Unassigned')
    return card
  }
  function drawDrafts(rows){
    const members=[...new Set(rows.map(r=>r.owner))].map(id=>({id,role:'worker'}))
    const roster=SwarmCast.roster([{id:'coordinator',role:'coordinator'},...members,{id:'verifier',role:'verifier'}])
    if(planning){
      agents=roster
      options()
      get('counts').textContent=rows.length+' open task'+(rows.length===1?'':'s')
    }
    get('draftBoard').hidden=!rows.length
    get('drafts').replaceChildren(...rows.map(r=>sheet({...r,state:planning?'Planned':'Next run'},roster.find(p=>p.id===r.owner),true).row))
    refresh()
  }
  function checklist(items){
    get('pins').hidden=get('checklist').hidden=false
    taskRows.clear()
    get('items').replaceChildren()
    for(const item of items){
      const card=sheet(item,agents[item.owner],false)
      taskRows.set(item.key,card)
      get('items').append(card.row)
      if(item.detail)sticky(card,item.state,item.detail,null,'alert')
    }
    refresh()
  }
  function update(event){
    const card=taskRows.get(event.key)
    if(!card)return
    const state=event.state
    card.row.dataset.state=card.tag.textContent=state
    card.detail=event.detail||''
    const tone=['Blocked','Stopped','Unconfirmed','Conflict'].includes(state)?'alert':state==='Verified'?'done':'work'
    const author=state==='Verified'?'Verification':card.person?.name||'Workshop'
    const message=card.detail?state+' · '+card.detail:state
    sticky(card,author,message,event.t,tone)
    refresh()
  }
  function workerPost(e){
    if(!taskRows.size||e.boardKind==='brief'||/^(?:@[\w-]+[,:]?\s+)*(START|LANDED|BLOCKED|PASS)\b/i.test(e.answer))return
    const keys=new Set(e.answer.toUpperCase().match(/\bT\d\d\b/g))
    if(!keys.size){
      const owned=[...taskRows.values()].filter(c=>c.owner===e.i)
      if(owned.length===1)keys.add(owned[0].key)
    }
    for(const key of keys)sticky(taskRows.get(key),agents[e.i]?.name||'Workshop',e.answer,e.t,'work')
  }
  function activity(busy){
    slots.forEach(({chip,number,unused},i)=>{
      const state=closed?'Ended':busy?.[i]===true?'Busy':busy?.[i]!==false?'Unknown':unused?'Unused':'Idle'
      chip.dataset.state=state
      chip.textContent='Slot '+number+' · '+state
    })
  }
  function event(e,people,crew){
    if(e.kind==='crew'){agents=people;options();if(local)readState()}
    if(e.kind==='planning'){
      document.body.classList.add('planning')
      document.body.classList.remove('running')
      get('status').textContent='Planning'
      get('pins').hidden=false
      planning=true
      refresh()
      if(local)readState()
    }
    if(e.kind==='drafts'){
      if(!local||!version)drawDrafts(e.rows)
      else if(version && version!==e.version)readState()
    }
    if(e.kind==='sticky'){
      sticky(taskRows.get(e.key),e.author,e.text,e.t)
      if(!closed&&version)get('pinResult').textContent='Post-it posted to '+e.key+'.'
    }
    if(e.kind==='post'||e.kind==='decision')workerPost(e)
    if(e.kind==='capacity'){
      const cfg=e.config
      const summary=cfg.slots+' request slot'+(cfg.slots===1?'':'s')+' · '+e.context.toLocaleString('en-US')+' tokens each'
      get('capacity').textContent=get('pool').textContent=summary
      slots=Array.from({length:cfg.slots},(_,i)=>{
        const number=i+1,chip=el('span')
        const eligible=people.filter(p=>SwarmRouting.options(cfg,p).includes(number))
        chip.title=eligible.length?'Eligible agents: '+eligible.map(p=>p.name).join(', '):
          'No member of this team can use this slot. Check reservations in Swarm Control.'
        return {chip,number,unused:!eligible.length}
      })
      get('slots').replaceChildren(...slots.map(s=>s.chip))
      activity(null)
      people.forEach((person,i)=>{
        const slot=SwarmRouting.assigned(cfg,person)
        const label=el('span','route',slot?'Slot '+slot:'Auto · '+cfg.auto.join(', '))
        label.title='Eligible slots for @'+person.id
        crew[i].role.after(label)
      })
    }
    if(e.kind==='occupancy')activity(e.busy)
    if(e.kind==='pinboard'){
      get('pins').hidden=false
      get('cards').replaceChildren()
      get('addPin').disabled=!e.pins
      if(!e.pins)get('pinResult').textContent='Cannot read Pinboard.json. Check the file in the lab folder.'
      for(const pin of e.pins||[]){
        const card=el('article')
        const present=agents.some(person=>SwarmRouting.relevant([pin],person).length)
        card.append(el('strong','',pin.to+(present?'':' · off duty')),pin.text)
        get('cards').append(card)
      }
      refresh()
    }
    if(e.kind==='done'||e.kind==='error'){
      closed=true
      dialog.close()
      activity(null)
      refresh()
    }
  }
  return {event,checklist,update}
})()
const controlEvent=taskBoard.event, showChecklist=taskBoard.checklist, updateItem=taskBoard.update
