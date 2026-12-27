// Same seeded AI decisions and full games, alternating order. Materialize
// only the requested local Git revision's simulation sources, no checkout.
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs')
const path=require('node:path')
const rounds=Number(process.env.MATCH_ROUNDS||6),pairs=Number(process.env.BENCH_PAIRS||2)
assert(Number.isInteger(rounds)&&rounds>0&&rounds<=500)
assert(Number.isInteger(pairs)&&pairs>0&&pairs%2===0)
const run=(file,args)=>execFileSync(file,args,{windowsHide:true,timeout:600000})
const reference=run('git',['rev-parse','--verify','--end-of-options',(process.argv[2]||'HEAD')+'^{commit}']).toString().trim()
assert(/^[a-f0-9]{40,64}$/.test(reference))
const base='work/bench/match-'+reference.slice(0,12)
fs.mkdirSync(base,{recursive:true})
fs.mkdirSync('work/reports',{recursive:true})
const asm=process.arch==='arm64'?'aarch64.S':'x64.S'
for(const file of ['physics.h','kernel.h','aim.h',asm]){
  fs.writeFileSync(base+'/'+file,run('git',['show',reference+':native/'+file]))
}
const result={reference,rounds,pairs,tests:[]}
const paths={}
for(const [name,dir] of [['base',base],['candidate','native']]){
  const out=paths[name]=path.resolve(base,name+(process.platform==='win32'?'.exe':''))
  const legacy=!fs.readFileSync(dir+'/physics.h','utf8').includes('MovingPairs moving')
  run(process.env.CC||'gcc',['-std=gnu17','-O3','-ffp-contract=off','-fno-fast-math','-fno-math-errno',
    ...(legacy?['-DEMBER_LEGACY']:[]),'-I'+dir,'work/match-loop.c',dir+'/'+asm,'-o',out,'-lm'])
}
let verified
const seen=new Set()
for(const level of [2,1]){
  const times={base:[],candidate:[]}
  const warm=(name)=>run(paths[name],['1',String(level)]).toString().trim()
  const kernel=warm('candidate').split(' ')[0]
  if(seen.has(kernel))continue
  seen.add(kernel)
  assert.equal(warm('candidate'),warm('base'))
  for(let round=0;round<pairs;round++){
    for(const name of round%2?['candidate','base']:['base','candidate']){
      const start=process.hrtime.bigint()
      const row=run(paths[name],[String(rounds),String(level)])
      const elapsed=Number(process.hrtime.bigint()-start)/1e9
      const [id,games,shots,steps,checksum]=row.toString().trim().split(' ')
      assert.equal(id,kernel)
      assert.equal(Number(games),3*rounds)
      const trace={games:+games,shots:+shots,steps:+steps,checksum}
      verified??=trace
      assert.deepEqual(trace,verified,'Different game outcomes')
      times[name].push(elapsed)
    }
  }
  const median=a=>{const t=a.slice().sort((x,y)=>x-y);return (t[pairs/2]+t[pairs/2-1])/2}
  const before=median(times.base),after=median(times.candidate)
  result.tests.push({kernel,...verified,times,before,after,speed:before/after})
  console.log(kernel,verified.games,'games',verified.shots,'shots',verified.steps,'steps',
    before.toFixed(3),'->',after.toFixed(3),'seconds',(before/after).toFixed(3)+'x')
  fs.writeFileSync('work/reports/matches-paired.json',JSON.stringify(result,null,2))
}
