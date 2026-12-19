// Swarmstead office: pixel agents walk from the meeting room to their desk or the lab,
// type while they work, and carry notes to whoever their post was for.
(()=>{
const cv=document.getElementById('office');if(!cv)return
const W=400,H=190,ctx=cv.getContext('2d'),bg=document.createElement('canvas'),bx=bg.getContext('2d')
let S=4,now=performance.now(),last=now,boardNotes=0,fly=[]
const DOOR={meet:64,work:204,lab:338},AISLE={meet:132,work:134,lab:134},HALL=171
const SEATS=[[44,52,22],[84,52,106],[44,103,44],[84,103,84],[22,78,22],[106,78,106],[64,52,22],[64,103,64]]
  .map(([x,y,lane],k)=>({x,y,lane,key:'seat'+k}))
const DESKS=[[160,40],[204,40],[248,40],[160,92],[204,92],[248,92]]
const BENCH=[[312,40],[364,40],[312,92],[364,92]]
const DESKSPOT=DESKS.map(([x,y],k)=>({x,y:y+24,lane:x+22,key:'desk'+k}))
const LABSPOT=BENCH.map(([x,y],k)=>({x:x-6,y:y+24,lane:338,key:'lab'+k}))
const BOARD={x:64,y:40,lane:22,key:'board'}
const r=(g,x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)}
const roomOf=p=>p.y>150?'hall':p.x<130?'meet':p.x<278?'work':'lab'
let agents=[]
const isLab=role=>/verif|\bqa\b|quality|test/i.test(role||'')
function agent(i,role,name,old){
  const a=old||{i,pos:{...SEATS[i%8]},at:SEATS[i%8],q:[],want:'idle',wantAt:0,idleDelay:0,bubble:'',got:0,from:'',carry:0,to:''}
  a.i=i;a.role=role;a.name=name||('Agent '+(i+1))
  return a}
function regroup(){
  let w=0,l=0
  agents.forEach(a=>{a.lab=isLab(a.role);a.station=a.lab?LABSPOT[l++%LABSPOT.length]:DESKSPOT[w++%DESKSPOT.length];a.seat=SEATS[a.i%8]})}
function setCrew(roles,names){agents=roles.map((ro,j)=>agent(j,ro,names&&names[j],agents[j]));agents.length=roles.length;regroup()}
setCrew(['Gameplay','Quality assurance','UE C++','Verifier'],['Rowan','Fern','Iris','Alder'])

function route(a,b){
  const ra=roomOf(a),rb=roomOf(b),p=[],la=a.lane??a.x,lb=b.lane??b.x
  if(ra!=='hall')p.push({x:la,y:a.y},{x:la,y:AISLE[ra]})
  if(ra===rb&&ra!=='hall'){p.push({x:lb,y:AISLE[rb]},{x:lb,y:b.y},{x:b.x,y:b.y});return p}
  if(ra!=='hall')p.push({x:DOOR[ra],y:AISLE[ra]},{x:DOOR[ra],y:HALL});else p.push({x:a.x,y:HALL})
  if(rb!=='hall')p.push({x:DOOR[rb],y:HALL},{x:DOOR[rb],y:AISLE[rb]},{x:lb,y:AISLE[rb]},{x:lb,y:b.y},{x:b.x,y:b.y})
  else p.push({x:b.x,y:HALL},{x:b.x,y:b.y})
  return p}
function beside(t){
  const b=target(t)
  const side=(b.lane??b.x)<b.x?-12:12
  return {x:b.x+side,y:b.y,lane:b.lane,key:'beside'}}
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
      let move=72*dt
      while(move>0&&it.pts.length){
        const p=it.pts[0],dx=p.x-a.pos.x,dy=p.y-a.pos.y,dist=Math.hypot(dx,dy)
        if(dist<=move){a.pos.x=p.x;a.pos.y=p.y;move-=dist;it.pts.shift()}
        else{a.pos.x+=dx/dist*move;a.pos.y+=dy/dist*move;move=0}}
      if(!it.pts.length){a.at=it.d.key==='beside'?null:it.d;a.q.shift()}
    }else if(it.k==='give'){
      if(!it.t0){it.t0=now;const who=agents[it.to];a.to=it.to==='board'?'the board':who?who.name:''
        fly.push({t0:now,a,to:it.to,from:{x:a.pos.x+4,y:a.pos.y-10}})}
      if(now-it.t0>=550){
        a.carry=Math.max(0,a.carry-1)
        if(it.to==='board')boardNotes++
        else if(agents[it.to]){agents[it.to].got=now+2600;agents[it.to].from=a.name}
        a.q.shift()}
    }else if(it.k==='after'){a.to='';want(a,'idle',2500);a.q.shift()}
  }
  fly=fly.filter(f=>now-f.t0<550)
}

// ---------- drawing ----------
function background(){
  bg.width=W*S;bg.height=H*S;const g=bx;g.setTransform(S,0,0,S,0,0);g.imageSmoothingEnabled=false
  r(g,0,0,W,H,'#c9c3b4');for(let x=0;x<W;x+=12)r(g,x,154,1,36,'#bdb6a6');for(let y=162;y<H;y+=9)r(g,0,y,W,1,'#bdb6a6')
  for(const [j,x0,w] of [[0,0,128],[1,132,144],[2,280,120]]){
    g.save();g.beginPath();g.rect(x0,0,w,150);g.clip()
    for(let y=20;y<150;y+=32)for(let x=x0;x<x0+w;x+=32)g.drawImage(Pixels.floor(j),x,y,32,32)
    r(g,x0,22,w,4,'#2c262c33')
    g.restore()
  }
  for(const [x0,w] of [[0,128],[132,144],[280,120]]){r(g,x0,0,w,20,'#2f4050');r(g,x0,20,w,2,'#22303c')}
  r(g,128,0,4,150,'#1c2731');r(g,276,0,4,150,'#1c2731')
  r(g,0,150,W,4,'#1c2731');for(const k in DOOR)r(g,DOOR[k]-9,150,18,4,'#c9c3b4')
  // meeting room
  r(g,38,3,52,16,'#6b4428');r(g,40,5,48,12,'#c8955a')
  SEATS.forEach(s=>r(g,s.x-5,s.y-6,10,7,'#7a4a8a'))
  r(g,32,58,64,28,'#6e4426');r(g,32,58,64,26,'#a86e40');r(g,34,60,60,1,'#c08250')
  r(g,48,66,8,6,'#f4efe2');r(g,72,70,8,6,'#f4efe2');r(g,62,64,4,4,'#e9e9e9')
  plant(g,6,22);plant(g,112,128)
  // workstations
  shelf(g,140,3);shelf(g,236,3)
  DESKS.forEach(([x,y])=>{r(g,x-5,y+16,10,9,'#3b3b4a');r(g,x-15,y,30,13,'#6e4426');r(g,x-15,y,30,11,'#8b5a2b');r(g,x-14,y+1,28,1,'#a06c38')
    r(g,x-6,y-8,12,9,'#2b2f36');r(g,x-1,y+1,2,2,'#2b2f36');r(g,x+8,y+3,4,3,'#f2f2f2');r(g,x-12,y+4,5,4,'#dcdcdc')})
  plant(g,136,128);plant(g,262,128)
  // lab
  BENCH.forEach(([x,y])=>{r(g,x-6,y+16,10,9,'#55606a');r(g,x-20,y,40,12,'#7c8a92');r(g,x-20,y,40,10,'#9aa7ad');r(g,x-19,y+1,38,1,'#b8c3c8')
    r(g,x-12,y-8,12,9,'#2b2f36');r(g,x+6,y-4,3,6,'#7fd3e6');r(g,x+11,y-3,3,5,'#f29b9b');r(g,x+16,y-5,2,7,'#b5e48c')})
  for(const x of [284,302,370,388])r(g,x,2,12,18,'#2d3540')
  // hall
  r(g,150,156,8,14,'#e9f1f4');r(g,151,154,6,4,'#8fd3f0');r(g,96,156,14,12,'#c0392b');r(g,98,158,10,5,'#f6e7a8')
  plant(g,8,156);plant(g,388,156);plant(g,270,156)
  g.font='6px Pixel,monospace';g.fillStyle='#ffefd0'
  g.fillText('MEETING',6,147);g.fillText('WORKSTATIONS',136,147);g.fillStyle='#203a44';g.fillText('LAB',284,147)
}
function plant(g,x,y){r(g,x+2,y+8,8,7,'#b9653a');r(g,x+3,y+15,6,1,'#7b3f22');for(const [dx,dy] of [[0,4],[4,0],[8,4],[2,2],[6,2],[4,5]])r(g,x+dx,y+dy,4,4,dy?'#3f8f4f':'#5fb860')}
function shelf(g,x,y){r(g,x,y,30,17,'#5b3a22');r(g,x+1,y+1,28,7,'#3a2414');r(g,x+1,y+9,28,7,'#3a2414');
  ['#c0392b','#2e86c1','#f1c40f','#27ae60','#8e44ad','#e67e22'].forEach((c,k)=>{r(g,x+2+k*4,y+2,3,6,c);r(g,x+3+k*4,y+10,3,6,c)})}
function sprite(g,a,x,y,view,f){
  r(g,x-7,y-2,14,3,'#21182e50')
  const frame=view==='walk'||view==='back'?f%2:0
  g.drawImage(Pixels.sprite(a.style??a.i,view,frame),x-10,y-20,20,20)
}
function note(g,x,y){r(g,x,y,5,6,'#fffdf0');r(g,x+1,y+1,3,1,'#9aa');r(g,x+1,y+3,3,1,'#9aa');r(g,x,y+5,5,1,'#d9d2b8')}
function bubble(g,x,y,text,warm){
  g.font='7px Pixel,monospace'
  while(text.length>1&&g.measureText(text).width>33)text=text.slice(0,-2)+'…'
  const w=Math.ceil(g.measureText(text).width)+6,bx0=Math.max(1,Math.min(W-w-1,Math.round(x-w/2))),by=y-33
  r(g,bx0,by,w,10,'#3a2a20');r(g,bx0+1,by+1,w-2,8,warm?'#fff1c2':'#fffdf6');r(g,x-1,by+10,3,2,'#3a2a20')
  g.fillStyle='#3a2a20';g.fillText(text,bx0+3,by+7)}
function working(a){return a.want==='work'&&a.at===a.station&&!a.q.length}
function draw(){
  const g=ctx;g.setTransform(1,0,0,1,0,0);g.imageSmoothingEnabled=false;g.drawImage(bg,0,0);g.setTransform(S,0,0,S,0,0)
  const t=now,busy=new Set(agents.filter(working).map(a=>a.station.key))
  DESKS.forEach(([x,y],k)=>screen(x-5,y-7,10,6,busy.has('desk'+k),t,k))
  BENCH.forEach(([x,y],k)=>screen(x-11,y-7,10,6,busy.has('lab'+k),t,k+7))
  for(const x of [284,302,370,388])for(let j=0;j<5;j++)r(g,x+2+(j%2)*5,4+j*3,2,1,((t/300+j+x)|0)%3?'#47e08a':'#e0b247')
  for(let k=0;k<Math.min(boardNotes,24);k++)r(g,42+(k%8)*6,6+((k/8)|0)*4,4,3,['#fff1a8','#ffc2c2','#c2f0ff','#d4ffb5'][k%4])
  const order=[...agents].sort((a,b)=>a.pos.y-b.pos.y),f=(t/160)|0
  for(const a of order){
    const x=Math.round(a.pos.x),y=Math.round(a.pos.y)
    const view=a.q.length&&a.q[0].k==='walk'?'walk':working(a)?'back':a.at&&a.at.key.startsWith('seat')?'sit':'stand'
    sprite(g,a,x,y,view,view==='back'?(t/170|0):f)
    if(a.carry)note(g,x+4,y-10)
    if(selected===a.i){r(g,x-6,y+1,12,1,'#ffdd68')}
  }
  for(const fl of fly){const tgt=fl.to==='board'?{x:64,y:10}:agents[fl.to]?{x:agents[fl.to].pos.x,y:agents[fl.to].pos.y-20}:fl.from,u=(now-fl.t0)/550
    note(g,Math.round(fl.from.x+(tgt.x-fl.from.x)*u),Math.round(fl.from.y+(tgt.y-fl.from.y)*u-Math.sin(u*Math.PI)*10))}
  const occupied=[]
  for(const a of order){
    const x=Math.round(a.pos.x),y=Math.round(a.pos.y)
    if(occupied.some(p=>Math.abs(p.x-x)<44&&Math.abs(p.y-y)<14))continue
    occupied.push({x,y})
    if(a.got>now)bubble(g,x,y,'Received',true)
    else if(a.carry)bubble(g,x,y,'To '+(a.to||'…'),true)
    else if(working(a))bubble(g,x,y,a.lab?'Checking':'Working')
    else{g.font='6px Pixel,monospace';const w=g.measureText(a.name).width;g.fillStyle='rgba(20,20,30,.55)';g.fillText(a.name,Math.round(x-w/2),y-22)}
  }
}
function screen(x,y,w,h,on,t,k){
  const g=ctx
  if(!on){r(g,x,y,w,h,'#1e2a30');return}
  r(g,x,y,w,h,'#173a3a')
  for(let j=0;j<3;j++){const len=2+(((t/220|0)+j*3+k)*7)%(w-3);r(g,x+1,y+1+j*2,len,1,['#7fffd4','#ffd479','#9ad1ff'][j])}}
let selected=-1
function resize(){
  const want=4
  if(want!==S||cv.width!==W*S){S=want;cv.width=W*S;cv.height=H*S;background()}}
new ResizeObserver(resize).observe(cv);resize()
if(document.fonts)document.fonts.ready.then(background)
cv.addEventListener('click',ev=>{
  const b=cv.getBoundingClientRect(),x=(ev.clientX-b.left)*W/b.width,y=(ev.clientY-b.top)*H/b.height
  let best=-1,d=14;agents.forEach(a=>{const e=Math.hypot(a.pos.x-x,a.pos.y-8-y);if(e<d){d=e;best=a.i}})
  if(best>=0&&typeof filter==='function')filter(selected===best?-1:best)})
function frame(t){if(t-last>=32){const dt=Math.min(.1,(t-last)/1000);last=now=t;step(dt);draw()}requestAnimationFrame(frame)}
requestAnimationFrame(frame)

window.swarmOffice={
  select(i){selected=i},
  event(e,live,names,people){
    now=performance.now()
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
