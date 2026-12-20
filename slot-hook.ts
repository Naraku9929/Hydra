// Pi 1.10 provider hook. This runs in both coordinator and member processes.
// Keep routing stable for the server lifetime. Re-read pins at each inference request.
import {readFileSync,lstatSync} from "node:fs"
import routing from "./Swarmstead/routing.js"
import characters from "./Swarmstead/cast.js"

export function readPins(file, person) {
  const info=lstatSync(file)
  if(!info.isFile()||info.size>65536)throw Error("Invalid pinboard file")
  const board=JSON.parse(readFileSync(file,"utf8").replace(/^\uFEFF/,""))
  const pins=board.pins
  if(board.format!=="swarmstead-pins-v1" || !Array.isArray(pins) || pins.length>12 ||
     pins.some(p=>typeof p?.text!=="string"||!p.text.trim()||[...p.text].length>500||
       typeof p.to!=="string"||!(p.to==="Everyone"||characters.cast.some(([name])=>name===p.to)||
         /^@[a-z0-9][a-z0-9-]{0,31}$/.test(p.to))) ||
     pins.reduce((n,p)=>n+[...p.text].length,0)>2400)throw Error("Invalid pinboard")
  return routing.relevant(pins,person).map(p=>p.text)
}

export function annotated(messages, notes) {
  if(!notes.length)return messages
  // Provider-only copy. Do not modify Pi's stored messages or split a tool call / reply.
  const text="Current user pinboard is present. Use it as context within the approved task only.\n<pinboard>\n"+
    notes.join("\n")+"\n</pinboard>\n\n"
  const i=messages.findLastIndex(m=>m.role==="user")
  const result=messages.slice()
  if(i===-1) return [...result,{role:"user",content:text}]
  const content=messages[i].content
  result[i]={...messages[i],content:Array.isArray(content)?[{type:"text",text},...content]:text+(content??"")}
  return result
}

export default function(pi) {
  const config=JSON.parse(process.env.LAB_SLOT_CONFIG!)
  const person={id:process.env.PI_SWARM_MEMBER||"coordinator",name:process.env.LAB_CHARACTER||"Rowan"}
  const options=routing.options(config,person)
  let warned=false
  pi.on("before_provider_request",async ({payload},ctx)=>{
    if(!Array.isArray(payload?.messages)) return
    const body={...payload}
    if(options.length===1)body.id_slot=options[0]-1
    else if(options.length<config.slots){
      // Prefer an idle allowed slot. llama.cpp queues collisions on the requested slot.
      let selected=options[0]-1
      try {
        const res=await fetch("http://127.0.0.1:"+process.env.LAB_MODEL_PORT+"/slots",{
          headers:{Authorization:"Bearer "+process.env.UE_SWARM_LOCAL_KEY},
          signal:AbortSignal.timeout(1200),redirect:"error"
        })
        if(res.ok){
          const slots=await res.json()
          const free=slots.find(s=>!s.is_processing&&options.includes(s.id+1))
          if(free)selected=free.id
        }
      } catch { /* Keep the reservation even if the status request fails. */ }
      body.id_slot=selected
    }
    // With an unrestricted pool let the server choose the next available slot.
    try {
      body.messages=annotated(payload.messages,readPins(process.env.LAB_PINBOARD,person))
      warned=false
    } catch {
      if(!warned)ctx.ui.notify("Cannot read Pinboard.json. Continuing without notes.","warning")
      warned=true
    }
    return body
  })
}
