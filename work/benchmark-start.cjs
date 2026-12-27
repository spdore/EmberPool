// First completed frame, from native entry to drain(), excluding OS launch,
// window exposure and audio startup. Rotate order, keep every observation.
const {execFileSync}=require('node:child_process')
const {readFileSync,writeFileSync,mkdirSync}=require('node:fs')
const {resolve,basename}=require('node:path')
const assert=require('node:assert/strict')
const gpu=require('./gpu.cjs')
const [binary='work/bin/Ember.exe',png,previous]=process.argv.slice(2)
const variants=[
  {name:'serial',exe:binary,args:['--serial']},
  {name:'threaded',exe:binary,args:[]},
]
if(png)variants.unshift({name:'png',exe:png,args:['--serial']})
if(previous)variants.unshift({name:'old',exe:previous,args:[]})
const n=variants.length,rounds=+(process.env.STARTUP_ROUNDS||2*n)
assert(Number.isInteger(rounds)&&rounds>0&&rounds<=60)
const result={rounds,executables:variants.map(v=>basename(v.exe)),samples:[],median:{}}
const where='work/reports/startup.json'
mkdirSync('work/reports',{recursive:true})
for(let round=-1;round<rounds;round++){
  const first=round<0?0:round%n,step=round>=n&&Math.floor(round/n)%2?-1:1
  for(let k=0;k<n;k++){
    const {name,exe,args}=variants[(first+k*step+n)%n]
    execFileSync(resolve(exe),['--test','--startup',...args],{windowsHide:true,timeout:60000})
    const log=readFileSync('work/reports/native.log','utf8')
    const screen=log.match(/^Output (.+)$/m)?.[1],model=log.match(/^GPU (.+)$/m)?.[1]
    assert.match(screen,/x1, HDR format 10 \+ D32F/)
    assert.ok(model&&log.includes('HUD atlas'))
    result.settings??={screen,model}
    assert.deepEqual(result.settings,{screen,model})
    const ms=re=>{
      const value=Number(log.match(re)?.[1])
      assert.ok(Number.isFinite(value))
      return value
    }
    const data={
      stages:Object.fromEntries([...log.matchAll(/^startup +(\S+) +([.0-9]+) ms/gm)].map(([,k,t])=>[k,+t])),
      archive:ms(/^Assets .* in ([.0-9]+) ms/m),
      ready:ms(/^Ready in ([.0-9]+) ms/m),
      first:ms(/^First present in ([.0-9]+) ms/m),
      waited:log.includes('Texture workers')?ms(/([.0-9]+) ms main thread wait/):null,
    }
    assert.ok(data.archive<data.ready&&data.ready<=data.first)
    if(round<0)continue
    result.samples.push({round,name,...data,gpu:gpu()})
    console.log(round+1,name,data.ready,data.first)
    writeFileSync(where,JSON.stringify(result,null,2))
  }
}
for(const {name} of variants){
  const rows=result.samples.filter(s=>s.name===name)
  const median=key=>{
    const v=rows.map(r=>r[key]).sort((a,b)=>a-b)
    return v[0]===null?null:(v[(v.length-1)>>1]+v[v.length>>1])/2
  }
  result.median[name]={ready:median('ready'),first:median('first'),waited:median('waited')}
}
console.table(result.median)
writeFileSync(where,JSON.stringify(result,null,2))
