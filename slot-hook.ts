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

// Keep the beginning and the result (exit status, test summary, errors) of large logs.
// Never split a tool call from its reply or rewrite instructions or tool arguments.
export function excerpt(text,limit) {
  if(typeof text!=="string" || text.length<=limit)return text
  const marker="\n[Long tool output shortened. Request a narrower range for missing lines.]\n"
  const half=Math.floor((limit-marker.length)/2)
  return text.slice(0,half)+marker+text.slice(-half)
}

function shorten(content,limit){
  if(typeof content==="string")return excerpt(content,limit)
  if(!Array.isArray(content))return content
  return content.map(part=>part.type==="text"?{...part,text:excerpt(part.text,limit)}:part)
}

async function promptTokens(body){
  async function post(path,data){
    const response=await fetch("http://127.0.0.1:"+process.env.LAB_MODEL_PORT+path,{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+process.env.UE_SWARM_LOCAL_KEY},
      body:JSON.stringify(data)
    })
    if(!response.ok)throw Error("Token preflight failed: "+response.status)
    return response.json()
  }
  const {prompt}=await post("/apply-template",body)
  if(typeof prompt!=="string")throw Error("Missing chat template")
  const {tokens}=await post("/tokenize",{content:prompt,add_special:true,parse_special:true})
  return tokens.length
}

export async function fitRequest(body,capacity,count=promptTokens){
  const reply=Math.min(4096,body.max_tokens || body.max_completion_tokens || 4096)
  const budget=capacity-reply-128
  if(Buffer.byteLength(JSON.stringify(body))<budget)return body
  let request=body
  const newest=body.messages.findLastIndex(m=>m.role==="tool")
  for(const limit of [6000,1800,384]){
    if(await count(request)<=budget)return request
    const messages=request.messages.map((m,i)=>{
      if(m.role!=="tool")return m
      const size=(i===newest && limit===1800)?6000:limit
      return {...m,content:shorten(m.content,size)}
    })
    request={...request,messages}
  }
  // If the task itself is large, preserve it and make room by reducing the reply.
  const room=capacity-await count(request)-128
  if(room>=256 && room<reply){
    const key="max_completion_tokens" in request?"max_completion_tokens":"max_tokens"
    request[key]=room
  }
  return request
}

export default function(pi) {
  const config=JSON.parse(process.env.LAB_SLOT_CONFIG!)
  const person={id:process.env.PI_SWARM_MEMBER||"coordinator",name:process.env.LAB_CHARACTER||"Rowan"}
  const options=routing.options(config,person)
  let warned=false, warnedCount=false
  const capacity=Number(process.env.LAB_SLOT_CONTEXT)
  // Bound results before Pi saves them. Otherwise a recent giant tool reply can
  // be retained in full even after compact-and-retry.
  if(capacity)pi.on("tool_result",event=>{
    if(!["bash","read","ls","find","grep","read_board"].includes(event.toolName))return
    if(event.content?.some(p=>p.type==="text" && p.text.length>6000))
      return {content:shorten(event.content,6000)}
  })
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
    if(capacity){
      try {return await fitRequest(body,capacity)}
      catch {
        if(!warnedCount)ctx.ui.notify("Local token count unavailable. Keeping the tool output limit.","warning")
        warnedCount=true
      }
    }
    return body
  })
}
