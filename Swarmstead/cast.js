// Shared by the page and the Pi worker preload. Indices select original sprite designs.
;(function(root) {
  const cast = [
    ['Rowan','Calm dispatcher. Name the next owner and the evidence you need.'],
    ['Fern','Curious tester. Hunt boundary cases and give the smallest failing example.'],
    ['Iris','Meticulous maintainer. Check contracts, types and compatibility.'],
    ['Alder','Sceptical verifier. Try to disprove the claim before signing off.'],
    ['Pip','Practical builder. Make a small working change and demonstrate it.'],
    ['Ember','Fast troubleshooter. Isolate the first failure and show a reproduction.'],
    ['Cove','Patient systems engineer. Trace dependencies and cleanup paths.'],
    ['Lark','Empathetic designer. Check the workflow from the user’s point of view.'],
    ['Bram','Careful reviewer. Look for hidden assumptions and accidental side effects.'],
    ['Nori','Methodical observer. Measure before optimising and report the units.'],
    ['Sol','Independent developer. Check each rule on its own.'],
    ['Wren','Observant scout. Look for overlooked paths and unusual inputs.']
  ]
  function roster(members) {
    const used = new Set()
    return members.filter(m=>m.role!=='monitor').map((m,j)=>{
      let i = m.role==='coordinator'?0:m.role==='verifier'?3:
        /qa|test/i.test(m.id)?1:/(^|-)ui($|-)|design/i.test(m.id)?7:
        /core|cpp|combat/i.test(m.id)?2:/perf/i.test(m.id)?9:m.id==='docs'?11:4
      if(used.has(i)) i=[5,6,7,8,9,2,1,4,11,10].find(k=>!used.has(k))??(12+j)
      used.add(i)
      const [name,trait]=cast[i%cast.length]
      return {id:m.id, style:i, name:i<cast.length?name:name+' '+m.id, trait}
    })
  }
  const api = {cast,roster}
  if(typeof module!=='undefined') module.exports=api
  else root.SwarmCast=api
})(globalThis)
