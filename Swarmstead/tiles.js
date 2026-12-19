// One 128px cell per character, in the order defined by cast.js.
window.Pixels = (() => {
  const size = 128
  function load(src) {
    const sheet = new Image()
    sheet.src = src
    return sheet
  }
  const front = load('actors.png'), back = load('backs.png')
  const workshop = load('workshop.jpg')
  const ready = Promise.all([front,back,workshop].map(img => img.decode()))

  function portrait(style) {
    const face = document.createElement('div')
    face.className = 'face'
    face.setAttribute('aria-hidden','true')
    const cell = style % 12
    face.style.backgroundPosition = ((cell%4)*100/3)+'% '+(Math.floor(cell/4)*50)+'%'
    return face
  }

  // Reuse one decoded atlas per direction. Feet remain anchored at the floor point.
  function actor(g, style, x, y, direction, seated) {
    const image = direction === 'north' ? back : front
    const sx = (style % 4)*size, sy = Math.floor(style % 12 / 4)*size
    const height = seated ? 109 : 116
    g.save()
    g.translate(x,y)
    if (direction === 'west') g.scale(-1,1)
    g.drawImage(image, sx,sy,size,size, -height/2,-height,height,height)
    g.restore()
  }
  return {portrait, actor, workshop, ready}
})()
