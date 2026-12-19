// One file at a time. A late subscriber drains immutable chunks before the hot tail.
function followFeed(consume, finished) {
  let cursor=0, needed=null, delay=180
  window.receive=(start,events)=>{
    if(!Number.isSafeInteger(start)||!Array.isArray(events))return
    // A burst may seal the tail while the browser has consumed only part of it.
    // Fetch that chunk by its start, then resume at cursor. See Feed.CHUNK.
    if(start>cursor){needed=Math.floor(cursor/32)*32;return}
    if(start+events.length<=cursor)return
    const caughtUp=cursor>0 && needed===null
    for(let n=cursor-start;n<events.length;n++){
      consume(events[n],caughtUp && events.length-n<8)
      cursor++
    }
    needed=null
    delay=0
  }
  function poll(){
    if(finished())return
    const s=document.createElement('script')
    s.src=needed===null?'feed.js?t='+Date.now():'feed-'+needed+'.js'
    s.onload=s.onerror=()=>{
      s.remove()
      if(!finished())setTimeout(poll,needed===null?delay:80)
      delay=document.hidden?1300:200
    }
    document.body.append(s)
  }
  poll()
}
