// A shot from a settled pose used to force one expensive redraw. Compare
// GPU timestamps at the actual transition to moving balls, not an average
// over the hundreds of fast frames surrounding it. Use the same executable.
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {readFileSync,writeFileSync,mkdirSync}=require('node:fs')
const {basename,resolve}=require('node:path')
const gpu=require('./gpu.cjs')
const {env}=process
const binary=resolve(process.argv[2]||'work/bin/Ember.exe')
const rounds=+(env.BENCH_PAIRS||4)
const size=env.BENCH_RES||'2560x1440'
const modes=(env.GAME_MODES||'eight,sn').split(',')
const frames=480
assert(Number.isInteger(rounds)&&rounds>0&&rounds%2===0)
assert(modes.every(s=>s==='eight'||s==='sn'))
assert(/^\d+x\d+$/.test(size))
const [w,h]=size.split('x').map(Number)
const result={binary:basename(binary),size,rounds,frames,samples:[],rows:[]}
const report='work/reports/strokes.json'
mkdirSync('work/reports',{recursive:true})
mkdirSync('work/native',{recursive:true})
const median=a=>a.sort((a,b)=>a-b).slice(a.length/2-1,a.length/2+1).reduce((a,b)=>a+b)/2
for(const mode of modes){
  const actions=mode==='sn'?['roll']:['roll','skill']
  for(let round=0;round<rounds;round++)for(let k=0;k<2;k++){
    const underlay=Boolean((round+k)&1)
    const args=['--test','--bench','--cadence','--hud','--size='+size,'--frames='+frames,'--seconds=1','--scenes='+actions.join(',')]
    if(mode==='sn')args.push('--sn')
    if(!underlay)args.push('--no-underlay')
    execFileSync(binary,args,{windowsHide:true,timeout:90000})
    const log=readFileSync('work/reports/native.log','utf8')
    assert.ok(log.includes('Output '+w+' x '+h+', internal '+2*w+' x '+2*h+' x1, HDR format 10 + D32F'))
    assert.ok(log.includes('HUD atlas')&&log.includes('Fixed trace: '+frames+' frames'))
    const after=gpu()
    for(const chunk of log.split('cadence ').slice(1)){
      const action=chunk.split(':')[0]
      assert.ok(actions.includes(action))
      const trace=chunk.split('\n').filter(row=>row.startsWith('step ')).map(line=>{
        const [index,time,gpuUs,cpuMs,phase,age,baked,calls,upload]=line.slice(5).split(/ +/).map(Number)
        return {index,time,gpuUs,cpuMs,phase,age,baked,calls,upload}
      })
      assert.equal(trace.length,frames)
      const i=trace.findIndex((s,j)=>j>0&&trace[j-1].baked&&!s.baked)
      assert.ok(i>0&&trace[i].phase===4,'Expected a release from a stationary rack')
      const shot=trace[i]
      assert.equal(shot.age,underlay?2:1,'Unexpected underlay path at '+mode+' '+action)
      const maxUs=Math.max(...trace.map(s=>s.gpuUs))
      result.samples.push({mode,action,round,underlay,after,shot,maxUs,around:trace.slice(i-2,i+3)})
      console.log(mode,round+1,action,underlay?'restored':'redrawn',shot.index,shot.gpuUs,'us',shot.calls,'calls')
    }
    writeFileSync(report,JSON.stringify(result,null,2))
  }
  for(const action of actions){
    const samples=result.samples.filter(s=>s.mode===mode&&s.action===action)
    assert.equal(samples.length,rounds*2)
    assert.equal(new Set(samples.map(s=>s.shot.index)).size,1)
    const stats=flag=>{
      const shots=samples.filter(s=>s.underlay===flag).map(s=>s.shot)
      return {gpuUs:median(shots.map(s=>s.gpuUs)),calls:median(shots.map(s=>s.calls)),bytes:median(shots.map(s=>s.upload))}
    }
    const before=stats(false),after=stats(true)
    result.rows.push({mode,action,before,after,speed:before.gpuUs/after.gpuUs})
    console.log(mode,action,before.gpuUs,'->',after.gpuUs,'us')
  }
  writeFileSync(report,JSON.stringify(result,null,2))
}
