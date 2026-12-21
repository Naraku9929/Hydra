// Swarmstead office: pixel agents walk from the meeting room to their desk or the lab,
// type while they work, and carry notes to whoever their post was for.
(()=>{
const cv=document.getElementById('office');if(!cv)return
const W=1860, H=846, ctx=cv.getContext('2d')
cv.width=W
cv.height=H
let now=performance.now(),last=now,boardNotes=0,fly=[],selected=-1
const reduce=window.matchMedia('(prefers-reduced-motion: reduce)')
// Each destination has an approach path from its room door. Workstations
// use the aisles between the desks. The table is approached around its sides.
const HALL=788
const spot=(key,x,y,door,approach)=>({key,x,y,door,approach})
const SEATS=[
  [189,350,45,254],[445,350,580,254],[189,580,45,626],[445,580,580,626],
  [87,480,45,622],[550,480,580,622],[318,350,45,254],[318,580,45,626],
  [119,665,120,665],[503,665,503,665],[55,324,55,324],[576,324,576,324]
].map(([x,y,lane,row],i)=>spot('seat'+i,x,y,311,[[311,661],[lane,661],[lane,row],[x,row]]))
const DESKS=[[741,406],[935,406],[1128,406],[741,625],[935,625],[1128,625]]
const BENCH=[[1391,425],[1686,425],[1391,644],[1686,644]]
const DESKSPOT=DESKS.map(([x,y],k)=>{
  const lane=k%3===0?837:1032
  return spot('desk'+k,x,y,930,k<3?[[930,682],[lane,682],[lane,451],[x,451]]:[[930,682],[x,682]])
})
const LABSPOT=BENCH.map(([x,y],k)=>spot('lab'+k,x,y,1548,[[1548,y+42],[x,y+42]]))
const BOARD=spot('board',274,236,311,[[311,661],[45,661],[45,236]])
const r=(g,x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)}

let agents=[]
const isLab=role=>/verif|\bqa\b|quality|test/i.test(role||'')
function agent(i,role,name,old){
  const a=old||{i,pos:{...SEATS[i%SEATS.length]},at:SEATS[i%SEATS.length],q:[],want:'idle',wantAt:0,idleDelay:0,bubble:'',got:0,from:'',carry:0,to:''}
  a.i=i;a.distance??=0;a.role=role;a.name=name||('Agent '+(i+1))
  return a}
function regroup(){
  let w=0,l=0
  agents.forEach(a=>{a.lab=isLab(a.role);a.station=a.lab?LABSPOT[l++%LABSPOT.length]:DESKSPOT[w++%DESKSPOT.length];a.seat=SEATS[a.i%SEATS.length]})}
function setCrew(roles,names){agents=roles.map((ro,j)=>agent(j,ro,names&&names[j],agents[j]));agents.length=roles.length;regroup()}
setCrew(['Gameplay','Quality assurance','UE C++','Verifier'],['Rowan','Fern','Iris','Alder'])

function route(a,b){
  const path=[]
  if(a.door){
    path.push(...a.approach.slice().reverse())
    path.push([a.door,HALL])
  }
  if(b.door)path.push([b.door,HALL],...b.approach)
  path.push([b.x,b.y])
  return path.map(([x,y])=>({x,y}))
}
function beside(t){
  const b=target(t)
  const points=b.approach.slice()
  const [x,y]=points.pop()
  return spot('beside',x+(x>b.door?-45:45),y,b.door,points)
}

function walk(a,dest){a.q.push({k:'walk',dest})}
function target(a){return a.want==='work'?a.station:a.seat}
function snap(a){const t=target(a);a.q=[];a.pos={x:t.x,y:t.y};a.at=t;a.carry=0}
function want(a,w,delay){a.want=w;a.wantAt=now;a.idleDelay=delay}
function work(a,text,live){want(a,'work',0);if(text)a.bubble=text;if(!live)snap(a)}
function idle(a,delay,live){want(a,'idle',delay);if(!live)snap(a)}
function handoff(a,to,live){
  if(!live||a.q.length>12){to.forEach(t=>{if(t==='board')boardNotes++});return}
  to.forEach(t=>{
    const who=t==='board'?null:agents[t]
    if(t!=='board'&&!who)return
    a.carry++
    walk(a,()=>{a.to=who?who.name:'the board';return who?beside(who):BOARD})
    a.q.push({k:'give',to:t})})
  a.q.push({k:'after'})}

function step(dt){
  for(const a of agents){
    if(!a.q.length){
      const t=target(a)
      if(a.at!==t&&(a.want==='work'||now-a.wantAt>=a.idleDelay))walk(a,t)
      else continue}
    const it=a.q[0]
    if(it.k==='walk'){
      if(!it.pts){const d=typeof it.dest==='function'?it.dest():it.dest;it.d=d;it.pts=route(a.at||{x:a.pos.x,y:a.pos.y},d);a.at=null}
      let move=460*dt
      while(move>0&&it.pts.length){
        const p=it.pts[0],dx=p.x-a.pos.x,dy=p.y-a.pos.y,dist=Math.hypot(dx,dy)
        if(dist>0){a.direction=Math.abs(dx)>Math.abs(dy)?(dx>0?'east':'west'):(dy>0?'south':'north');a.distance+=Math.min(move,dist)}
        if(dist<=move){a.pos.x=p.x;a.pos.y=p.y;move-=dist;it.pts.shift()}
        else{a.pos.x+=dx/dist*move;a.pos.y+=dy/dist*move;move=0}}
      if(!it.pts.length){a.at=it.d;a.q.shift()}
    }else if(it.k==='give'){
      if(!it.t0){it.t0=now;const who=agents[it.to];a.to=it.to==='board'?'the board':who?who.name:''
        fly.push({t0:now,a,to:it.to,from:{x:a.pos.x+18,y:a.pos.y-60}})}
      if(now-it.t0>=550){
        a.carry=Math.max(0,a.carry-1)
        if(it.to==='board')boardNotes++
        else if(agents[it.to]){agents[it.to].got=now+2600;agents[it.to].from=a.name}
        a.q.shift()}
    }else if(it.k==='after'){a.to='';want(a,'idle',2500);a.q.shift()}
  }
  fly=fly.filter(f=>now-f.t0<550)
}

// The room image, all hit boxes, and chair masks share the same source coordinates.
function note(g,x,y){
  r(g,x-1,y-1,32,23,'#522c26')
  r(g,x+1,y+1,28,19,'#ffeba8')
  for(let i=0;i<7;i++){
    r(g,x+1+2*i,y+1+i,3,2,'#9e592e')
    r(g,x+26-2*i,y+1+i,3,2,'#9e592e')
  }
  r(g,x+12,y+7,6,6,'#b34330')
}
function working(a){return a.want==='work'&&a.at===a.station&&!a.q.length}
function label(g,x,y,text,colour){
  g.font='bold 23px Pixel,monospace'
  const w=Math.ceil(g.measureText(text).width)+24
  const left=Math.max(4,Math.min(W-w-4,Math.round(x-w/2)))
  r(g,left,y,w,32,'#271c24')
  r(g,left+3,y+3,w-6,26,colour)
  g.fillStyle='#221c24'
  g.fillText(text,left+12,y+23)
}
function draw(){
  const g=ctx
  g.imageSmoothingEnabled=false
  g.drawImage(Pixels.workshop,0,0,W,H)
  for(let k=0;k<Math.min(boardNotes,6);k++){
    r(g,240+(k%3)*20,88+Math.floor(k/3)*26,15,18,['#ffd886','#a9ead6','#ffc0ac'][k%3])
  }
  const order=[...agents].sort((a,b)=>a.pos.y-b.pos.y)
  const badges=[]
  for(const a of order){
    const x=Math.round(a.pos.x), y=Math.round(a.pos.y)
    const atDesk=a.at===a.station, sitting=a.at===a.seat
    const busy=working(a)
    const moving=a.q[0]?.k==='walk'
    const direction=atDesk?'north':moving?a.direction:'south'
    const stride=moving&&!reduce.matches?Math.round(Math.abs(Math.sin(a.distance/25))*6):0
    if(!atDesk&&!sitting){
      g.beginPath();g.ellipse(x,y-5,38,9,0,0,Math.PI*2)
      g.fillStyle='#27192155';g.fill()
    }
    Pixels.actor(g,a.style??a.i,x,y-stride,direction,sitting||atDesk)
    // Put the chair back in front of a seated agent. Leave the desk monitor visible.
    if(atDesk){
      const left=x-29, top=y-54
      g.drawImage(Pixels.workshop,left,top,58,60,left,top,58,60)
      if(busy){
        const sx=x-(a.lab?38:26),sy=y-(a.lab?156:141)
        r(g,sx,sy,48,15,'#19283e')
        for(let i=0;i<3;i++)r(g,sx+2,sy+1+i*5,8+((i*9+Math.floor(now/320))%31),3,['#77f8c0','#ffd185','#aeacff'][i])
      }
    }else if(sitting&&y===350){
      g.drawImage(Pixels.workshop,x-56,346,112,10,x-56,346,112,10)
    }
    if(a.carry)note(g,x+20,y-61)
    if(selected===a.i)r(g,x-42,y+2,84,5,'#ffcf5c')
    const action=a.got>now?'Received':a.carry?'To '+(a.to||'board'):busy?(a.lab?'Checking':'Working'):a.name
    const by=y-(atDesk?194:149)
    const left=Math.max(4,Math.min(W-132,x-65))
    if(!badges.some(b=>Math.abs(b.left-left)<133&&Math.abs(b.y-by)<35)){
      label(g,x,by,action,selected===a.i?'#ffd65d':a.carry||a.got>now?'#ffe699':busy?'#a6efd4':'#fff1ce')
      badges.push({left,y:by})
    }
  }
  for(const flight of fly){
    const target=agents[flight.to]
    const end=target?{x:target.pos.x,y:target.pos.y-64}:{x:265,y:103}
    const t=Math.min(1,Math.max(0,(now-flight.t0)/550))
    note(g,Math.round(flight.from.x+(end.x-flight.from.x)*t),Math.round(flight.from.y+(end.y-flight.from.y)*t-Math.sin(t*Math.PI)*70))
  }
}

cv.addEventListener('click',ev=>{
  const b=cv.getBoundingClientRect(),x=(ev.clientX-b.left)*W/b.width,y=(ev.clientY-b.top)*H/b.height
  let best=-1,d=62;agents.forEach(a=>{const e=Math.hypot(a.pos.x-x,a.pos.y-56-y);if(e<d){d=e;best=a.i}})
  if(best>=0&&typeof filter==='function')filter(selected===best?-1:best)})
function frame(t){if(document.body.classList.contains('planning'))return;if(t-last>=32){const dt=Math.min(.1,(t-last)/1000);last=now=t;step(dt);draw()}requestAnimationFrame(frame)}
Pixels.ready.then(()=>requestAnimationFrame(frame)).catch(()=>{
  cv.replaceWith(document.createTextNode('Office artwork missing. Keep the run folder together.'))
})

window.swarmOffice={
  select(i){selected=i},
  event(e,live,names,people){
    now=performance.now()
    if(reduce.matches)live=false
    const k=e.kind,a=agents[e.i]
    if(names)agents.forEach((x,j)=>{if(names[j])x.name=names[j]})
    if(k==='crew'){setCrew(e.roles,names);agents.forEach(snap)}
    if(people)agents.forEach((x,j)=>x.style=people[j]?.style)
    if(k==='round'){(e.roles||[]).forEach((ro,j)=>{if(agents[j])agents[j].role=ro});regroup()
      agents.forEach(x=>{x.bubble='';idle(x,0,live)})}
    if(k==='start'&&a)work(a,e.mode==='review'?'Reviewing the code':'Working on the task',live)
    if(k==='verify'&&a)work(a,'Checking the board',live)
    if(k==='member'&&a){
      if(e.cls==='hot')work(a,e.msg||e.state,live)
      else if(/stop/i.test(e.state||''))idle(a,0,live)
      else if(/wait/i.test(e.state||''))idle(a,3500,live)}
    if((k==='post'||k==='decision')&&a){
      let to=e.to
      if(!to||!to.length){const v=agents.findIndex(x=>/verif/i.test(x.role));to=k==='post'&&v>=0&&v!==e.i?[v]:['board']}
      handoff(a,to,live)}
    if(k==='done'||k==='error')agents.forEach(x=>idle(x,0,live))
  }}
})()
