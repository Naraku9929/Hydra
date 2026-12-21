// Applied to Pi and its Node workers. This is a guardrail, not a shell sandbox.
const net = require('node:net')
const connect = net.Socket.prototype.connect
const ports = new Set((process.env.LAB_PORTS || '').split(',').map(Number))
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0]
  const opts = typeof first === 'object' ? first : {port:first, host:args[1]}
  const pipe = opts.path || (typeof first === 'string' ? first : '')
  if (!(typeof pipe === 'string' && pipe.startsWith('\\\\.\\pipe\\')) &&
      !(opts.host === '127.0.0.1' && ports.has(Number(opts.port)))) {
    throw new Error('Swarmstead allows only the configured local endpoints')
  }
  return connect.apply(this, args)
}

// The stock controller supplies a member id, tools path and an appended prompt per child.
if (process.env.PI_SWARM_MEMBER && process.argv.includes('--append-system-prompt')) {
  const path = require('node:path')
  const fs = require('node:fs')
  const {roster} = require('./Swarmstead/cast.js')
  const dir = path.dirname(process.env.PI_SWARM_TOOLS)
  const plan = JSON.parse(fs.readFileSync(path.join(dir,'plan.json'),'utf8'))
  const me = roster(plan.members).find(m=>m.id===process.env.PI_SWARM_MEMBER)
  const i = process.argv.indexOf('--append-system-prompt')+1
  if(me) process.argv[i] += '\\nCharacter: '+me.name+'. '+me.trait+' Use your @id on the board.'
  if(process.env.LAB_SLOT_CONFIG){
    process.env.LAB_CHARACTER=me?.name||""
    process.argv.push('-e',path.join(__dirname,'slot-hook.ts'))
  }
  process.argv.push('--offline' ,'--no-approve','--no-mcp','--no-context-files')
}
