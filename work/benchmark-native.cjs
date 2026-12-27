// Compare real Present(0) completions. The native executable drains the queue
// after the last frame. Keep pairs balanced against power and clock drift.
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {readFileSync,writeFileSync,mkdirSync}=require('node:fs')
const {basename,resolve}=require('node:path')
const gpu=require('./gpu.cjs')
const env=process.env
const [base='work/bin/Control.exe',candidate='work/bin/Ember.exe']=process.argv.slice(2)
const count=Number(env.BENCH_PAIRS||4),seconds=Number(env.BENCH_SECONDS||3)
const modes=(env.GAME_MODES||'eight,sn').split(',')
const actions=(env.GAME_ACTIONS||'steady,aim,orbit,low,map,roll,skill,pull,menu').split(',')
const size=env.BENCH_RES
const fixed=Number(env.BENCH_FRAMES||0),hud=env.BENCH_HUD==='1'
const paged=env.BENCH_PAGED==='1',sse2=env.BENCH_SSE2==='1'
assert(Number.isInteger(fixed) && fixed>=0 && fixed<=250000 && (!fixed || seconds<=fixed*.1))
assert(count>0 && Number.isInteger(count) && count%2===0,'Choose an even pair count')
assert(Number.isFinite(seconds) && seconds>=.25 && seconds<=90)
assert(modes.every(m=>['eight','sn'].includes(m)))
assert(actions.every(a=>['steady','aim','orbit','low','map','roll','skill','pull','menu','curve','chalk','place'].includes(a)))
assert(!size||/^\d+x\d+$/.test(size))
const report={base:basename(base),candidate:basename(candidate),count,seconds,fixed,hud,paged,sse2,samples:[],rows:[]}
const path='work/reports/native-paired.json'
mkdirSync('work/reports',{recursive:true})
mkdirSync('work/native',{recursive:true})
const number=String.raw`(\d+(?:\.\d+)?)`
const pattern=new RegExp('^bench +\\w+ +(\\w+) +'+number+' fps \\| (\\d+) in '+number+
  's \\| ms p50 '+number+' p95 '+number+' p99 '+number+' \\| >1ms '+number+
  '% \\| best1s (\\d+) \\| reuse (\\d+)/(\\d+)$','gm')
const median=(arr,field)=>{
  const values=arr.map(x=>x[field]).sort((a,b)=>a-b),n=values.length/2
  return (values[n-1]+values[n])/2
}
function measure(binary,mode,scenes,round,build){
  const args=['--test','--bench','--seconds='+seconds,'--scenes='+scenes.join(',')]
  if(mode==='sn')args.push('--sn')
  if(size)args.push('--size='+size)
  if(fixed)args.push('--frames='+fixed)
  if(hud)args.push('--hud')
  if(paged && build==='candidate')args.push('--paged')
  if(sse2)args.push('--sse2')
  // Poll outside the timed section. Expose contention and throttling in the
  // raw samples without discarding slow runs or changing any device settings.
  const before=gpu()
  execFileSync(resolve(binary),args,{windowsHide:true,timeout:120000+scenes.length*(Math.max(fixed/20,seconds)+6)*1000})
  const after=gpu()
  const log=readFileSync('work/reports/native.log','utf8')
  if(fixed)assert.ok(log.includes('Fixed trace: '+fixed+' frames,'))
  assert.equal(log.includes('HUD atlas'),hud,'Check both builds support the requested interface')
  const match=log.match(/Output (\d+) x (\d+), internal (\d+) x (\d+) x(\d+), HDR format (\d+) \+ D32F/)
  assert(match,'Missing quality settings')
  const [w,h,iw,ih,msaa,hdr]=match.slice(1).map(Number)
  assert.deepEqual([iw,ih,msaa,hdr],[w*2,h*2,1,10],'Require native RGBA16F, D32F, 2 x 2 supersampling')
  if(size)assert.equal(w+'x'+h,size)
  const settings={w,h,iw,ih,msaa,hdr,device:log.match(/^GPU (.*)$/m)?.[1],kernel:log.match(/^(\w+) kernel,/m)?.[1]}
  report.settings??=settings
  assert.deepEqual(settings,report.settings)
  if(sse2)assert.equal(settings.kernel,'SSE2')
  const rows=[...log.matchAll(pattern)].map(([,action,...fields])=>{
    const [fps,frames,elapsed,p50,p95,p99,over1ms,best1s,hits,draws]=fields.map(Number)
    assert(frames>0 && frames===draws && (fixed?frames===fixed:elapsed>=seconds-.002))
    return {action,fps,frames,elapsed,p50,p95,p99,over1ms,best1s,hits}
  })
  assert.deepEqual(rows.map(x=>x.action).sort(),[...scenes].sort(),'Incomplete native run')
  report.samples.push({mode,round,build,before,after,rows})
  writeFileSync(path,JSON.stringify(report,null,2))
  const thermal=[before,after].some(s=>s?.thermalSlowdown==='Active')
  console.log(mode,round+1,build,rows.map(r=>r.action+' '+r.fps).join('  '),
    thermal?'[thermal slowdown]':'')
}
for(const mode of modes){
  // Skill is an eight-ball mode. The menu and free-placement harness
  // select their own table regardless of the snooker command line flag.
  const scenes=actions.filter(a=>mode==='sn'?!['skill','menu'].includes(a):a!=='place')
  if(!scenes.length)continue
  for(let round=0;round<count;round++){
    const pair=[[base,'base'],[candidate,'candidate']]
    if(round%2)pair.reverse()
    for(const [binary,build] of pair)measure(binary,mode,scenes,round,build)
  }
  for(const action of scenes){
    function metrics(build){
      const samples=report.samples.filter(s=>s.build===build && s.mode===mode)
        .map(s=>s.rows.find(x=>x.action===action))
      return Object.fromEntries(['fps','p50','p95','p99','over1ms'].map(k=>[k,median(samples,k)]))
    }
    const before=metrics('base'),after=metrics('candidate'),speed=after.fps/before.fps
    report.rows.push({mode,action,before,after,speed})
    console.log(mode,action,before.fps.toFixed(1),'->',after.fps.toFixed(1),speed.toFixed(3)+'x')
  }
  writeFileSync(path,JSON.stringify(report,null,2))
}
