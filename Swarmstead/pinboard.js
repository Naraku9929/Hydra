// A run only reads its own feed. Appending a pin requires a manual file choice.
const controlEvent=(()=>{
  const get=id=>document.getElementById(id)
  let closed=false, current=null
  function display(pins,people){
    current=pins
    get('pins').hidden=false
    get('cards').replaceChildren()
    get('pinHint').textContent=pins===null?'Cannot read Pinboard.json. Check the file in the lab folder.':
      'Add, edit or remove notes in Swarm Control.cmd → Pinboard. Changes reach the next model request.'
    get('compose').hidden=closed||!window.showOpenFilePicker||!pins
    for(const pin of pins||[]){
      const card=document.createElement('article')
      const title=document.createElement('strong')
      const present=people.some(person=>SwarmRouting.relevant([pin],person).length)
      title.textContent=pin.to+(present?'':' · off duty')
      card.append(title,document.createTextNode(pin.text))
      get('cards').append(card)
    }
  }
  async function save(event){
    event.preventDefault()
    const text=get('pinText').value.trim(),to=get('pinTo').value
    if(!text||closed||!current)return
    const status=get('pinResult')
    get('pinSave').disabled=true
    try{
      const [handle]=await window.showOpenFilePicker({multiple:false,types:[
        {description:'Lab pinboard',accept:{'application/json':['.json']}}]})
      if(handle.name!=='Pinboard.json')throw Error('Select Pinboard.json from the lab folder.')
      const file=await handle.getFile()
      if(file.size>65536)throw Error('Unexpected file size.')
      const data=JSON.parse(await file.text())
      if(data.format!=='swarmstead-pins-v1'||!Array.isArray(data.pins)||
        JSON.stringify(data.pins)!==JSON.stringify(current))throw Error('Board differs from the live view. Check the file and retry.')
      data.pins.push({to,text})
      if(data.pins.length>12||data.pins.reduce((n,p)=>n+[...p.text].length,0)>2400)
        throw Error('Board full. Remove a pin in Swarm Control.')
      const writer=await handle.createWritable({mode:'exclusive'})
      try{
        if(closed||(await handle.getFile()).lastModified!==file.lastModified)
          throw Error('Run ended or board changed. Check Swarm Control.')
        await writer.write(JSON.stringify(data,null,2)+'\n')
        await writer.close()
      }catch(error){await writer.abort().catch(()=>{});throw error}
      get('pinText').value=''
      status.textContent='Saved. The live board will refresh shortly.'
    }catch(error){
      status.textContent=error.name==='AbortError'?'Save cancelled.':error.message+' Use Swarm Control.cmd if needed.'
    }finally{get('pinSave').disabled=false}
  }
  get('pinForm').addEventListener('submit',save)
  return function(event,people,crew){
    if(event.kind==='capacity'){
      const cfg=event.config
      const summary=cfg.slots+' request slot'+(cfg.slots===1?'':'s')+' · '+event.context.toLocaleString('en-US')+' tokens each'
      get('capacity').textContent=summary
      get('pool').textContent=summary
      get('pinTo').replaceChildren(new Option('Everyone','Everyone'))
      people.forEach((person,i)=>{
        const slot=SwarmRouting.assigned(cfg,person)
        const label=document.createElement('span')
        label.className='route'
        label.textContent=slot?'Slot '+slot:'Auto · '+cfg.auto.join(', ')
        label.title='Eligible slots for @'+person.id
        crew[i].role.after(label)
        get('pinTo').add(new Option(person.name+' · @'+person.id,'@'+person.id))
      })
    }
    if(event.kind==='pinboard')display(event.pins,people)
    if(event.kind==='done'||event.kind==='error'){
      closed=true
      get('compose').hidden=true
      get('pinHint').textContent='Run history · Open Swarm Control.cmd to edit the current pinboard.'
    }
  }
})()
