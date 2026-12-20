// Shared by the Pi request hook and the offline dashboard. The UI counts from one.
;(function(root) {
  function assigned(config, person) {
    const table = config.assignments
    return table['@'+person.id] ?? table[person.name] ?? null
  }
  function options(config, person) {
    const slot = assigned(config, person)
    return slot ? [slot] : config.auto
  }
  function relevant(pins, person) {
    return pins.filter(p=>p.to==='Everyone'||p.to===person.name||p.to==='@'+person.id)
  }
  const api={assigned,options,relevant}
  if(typeof module!=='undefined') module.exports=api
  else root.SwarmRouting=api
})(globalThis)
