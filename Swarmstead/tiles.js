// All portraits, walking frames and floor tiles use the same native 64-pixel grid.
window.Pixels=(()=>{
  const ink='#292333', light='#fff1c7', cache=new Map()
  const palettes=[
    ['#73391e','#db9056','#ad433a','#ffd168','#ffd4a5'],
    ['#332338','#975546','#236553','#a4dc72','#b87253'],
    ['#553a89','#9865ce','#674796','#f9d060','#fac49e'],
    ['#b9c9cd','#f7ede1','#255669','#65e3dc','#c8875c'],
    ['#833d28','#e4813c','#324976','#ffc43e','#f5b382'],
    ['#932d33','#ed5644','#99384f','#f89f42','#864830'],
    ['#23374c','#476485','#1a686f','#82cbe9','#dc9068'],
    ['#294f49','#499577','#ab515f','#ffc3d3','#f1bc98'],
    ['#45333a','#91634a','#6a5663','#badb9a','#ae674b'],
    ['#243650','#4c5590','#35408c','#ffa5a2','#ffd5ac']]
  function make(key,paint){
    if(!cache.has(key)){
      const c=document.createElement('canvas');c.width=c.height=64
      const g=c.getContext('2d');g.imageSmoothingEnabled=false
      const rect=(x,y,w,h,col)=>{g.fillStyle=col;g.fillRect(x,y,w,h)}
      paint(rect,g)
      cache.set(key,c)
    }
    return cache.get(key)
  }
  function sprite(index,view='front',frame=0){
    const id=index%10, back=view==='back',walk=view==='walk'
    return make([index,view,frame].join('/'),r=>{
      const [hair,glint,coat,accent,skin]=palettes[id]
      const stripe=index<10?accent:'hsl('+((index*137)%360)+' 75% 70%)'
      const b=(x,y,w,h,col)=>{r(x-2,y, w+4,h,ink);r(x,y-2,w,h+4,ink);r(x,y,w,h,col)}
      const dx=walk?(frame?2:-2):0
      for(const side of [-1,1]){
        const x=side<0?20:34,y=view==='sit'?48:51+side*dx
        b(x,y,10,8,'#494064');r(x-1,y+6,12,4,ink);r(x,y+6,7,2,'#876152')
      }
      b(17,34,30,18,coat);r(18,50,28,3,ink);r(28,49,8,4,stripe)
      r(21,36,3,12,stripe);r(40,36,3,12,stripe)
      for(const side of [-1,1]){
        const x=side<0?10:46,y=37-side*dx-(back?frame*3:0)
        b(x,y,8,10,coat);r(x,y+6,8,3,accent);b(x+1,y+9,6,4,skin)
      }
      b(13,9,38,21,hair);b(18,5,28,8,hair);r(21,5,18,2,glint)
      if([1,2,7].includes(id)){b(8,16,8,19,hair);b(48,16,8,19,hair);r(8,28,8,4,stripe);r(48,28,8,4,stripe)}
      if(!back){
        b(16,17,32,16,skin);r(19,32,26,4,skin)
        for(const x of [22,38]){
          r(x,22,4,7,ink);r(x,22,2,2,light);r(x-3,29,6,2,'#c86453')
        }
        r(29,31,6,2,ink);r(14,12,36,6,hair)
        for(let j=0;j<4;j++){const x=16+j*8;r(x,12,6,5+(j+id)%4,hair);r(x,11,5,2,glint)}
        r(19,36,26,4,stripe);r(25,40,6,5,accent)
        if([2,3,8,9].includes(id)){
          for(const x of [17,34]){r(x,20,13,2,ink);r(x,29,13,2,ink);r(x,21,2,8,ink);r(x+11,21,2,8,ink)}
          r(30,23,4,2,ink)
        }
        if(id===3||id===8){r(18,31,7,5,hair);r(39,31,7,5,hair);r(23,34,18,4,hair);r(28,37,8,3,hair)}
      }else{
        r(16,17,32,15,hair);r(19,30,26,5,hair);r(20,36,24,4,stripe)
        r(28,42,8,6,stripe);r(31,40,2,10,light)
      }
      if(id===0){b(13,9,38,5,coat);b(28,6,8,8,accent);r(30,8,4,4,light)}
      if(id===1||id===7){b(38,6,9,6,accent);r(43,1,4,6,stripe);r(47,2,5,3,stripe);r(36,5,6,3,light)}
      if(id===2){b(13,8,10,6,accent);r(16,5,4,12,accent);r(16,9,4,4,light)}
      if(id===4||id===6){b(16,4,32,10,coat);b(11,11,42,4,stripe);r(22,5,4,6,light);r(34,5,4,6,light)}
      if(id===5||id===9){b(20,3,8,9,glint);b(30,1,7,11,glint);b(39,5,6,8,glint);r(13,12,38,3,stripe)}
      if(id===8){b(12,9,40,6,coat);r(17,5,30,6,coat);r(13,12,38,3,stripe)}
    })
  }
  function portrait(i){
    return make('portrait'+i,(r,g)=>{
      const base=palettes[i%10]
      r(0,0,64,64,base[2]);r(0,4,64,38,'#a6d4c4')
      for(let x=0;x<64;x+=8)r(x,8+(x*5%19),4,4,light)
      r(0,39,64,25,'#649782');r(0,48,64,16,'#375761')
      g.drawImage(sprite(i),6,0,52,52,0,0,64,64)
    })
  }
  function floor(theme){
    const [base,seam,shine]=[['#45648a','#385574','#53789b'],['#b77a49','#965936','#cf9155'],['#bed5cf','#93b5b7','#dfebe0']][theme]
    return make('tile'+theme,r=>{
      r(0,0,64,64,base)
      for(let y=0;y<64;y+=16){
        r(0,y,64,2,seam);r(0,y+2,64,1,shine)
        for(let x=0;x<64;x+=theme===1?64:16){
          r(theme===1?y:x,y,2,16,seam)
          if(theme===0){r(x+7,y+6,3,7,shine);r(x+5,y+8,7,3,shine)}
          if(theme===1){r((y+11)%48,y+8,15,1,seam);r((y+16)%48,y+10,8,1,shine)}
          if(theme===2){r(x+3,y+4,5,1,shine);r(x+3,y+5,1,4,shine)}
        }
      }
    })
  }
  return {sprite,portrait,floor}
})()
