// Run with node tests/feed-reader.cjs. Simulate a burst between file:// polls.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const events = [], requests = [], queue = []
const scripts = new Map()
const context = {
  window:{},
  setTimeout:fn=>queue.push(fn),
  document:{
    createElement:()=>({remove(){}}),
    body:{append(script){
      const name = script.src.split('?')[0]
      requests.push(name)
      assert.ok(scripts.has(name), name)
      context.window.receive(...scripts.get(name))
      script.onload()
    }}
  }
}
const publish = (name,base,n) => scripts.set(name,[base,Array.from({length:n},(_,i)=>i+base)])
vm.runInNewContext(fs.readFileSync('Swarmstead/feed-reader.js','utf8'), context)
publish('feed.js',0,11)
context.followFeed(e=>events.push(e),()=>events.length===73)
publish('feed-0.js',0,32)
publish('feed-32.js',32,32)
publish('feed.js',64,9)
for(let i=0;i<10&&queue.length;i++)queue.shift()()
assert.deepEqual(events,Array.from({length:73},(_,i)=>i))
assert.deepEqual(requests,['feed.js','feed.js','feed-0.js','feed.js','feed-32.js','feed.js'])
console.log('Partial chunk and multi-chunk catch-up passed')
