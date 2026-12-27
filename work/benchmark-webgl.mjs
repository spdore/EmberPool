// Compare the working tree with a local commit on the same WebGL device.
// All resources stay local. The instrumentation exists only in these two
// in-memory bundles and never ships in app/bundle.js or the web build.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'})
const reference=git('rev-parse','--verify','--end-of-options',(process.argv[2]||'HEAD')+'^{commit}').trim()
const env=process.env
const [width,height]=(env.BENCH_RES||'1280x720').split('x').map(Number)
const rounds=Number(env.BENCH_PAIRS||4), frames=Number(env.BENCH_FRAMES||16)
const fixedFrames=Number(env.BENCH_FIXED_FRAMES||Math.max(frames,60))
const modes=(env.GAME_MODES||'eight,sn').split(',')
const actions=(env.GAME_ACTIONS||'aim,orbit,bar,far,close,map,roll,watch,still').split(',')
assert([width,height,frames,fixedFrames].every(n=>Number.isInteger(n)&&n>0))
assert(Number.isInteger(rounds) && rounds>=2 && rounds%2===0,'Use an even number of pairs')
assert(modes.every(m=>['eight','sn','skill'].includes(m)))
assert(actions.every(a=>['aim','orbit','bar','far','close','map','roll','watch','still','gallery','masse','steady','low','chalk'].includes(a)))

async function bundle(rev){
  const result=await build({
    entryPoints:['app/main.mjs'],bundle:true,minify:true,write:false,
    plugins:[{name:'measure',setup(builder){
      builder.onLoad({filter:/\.(mjs|json)$/},({path})=>{
        const file=relative(process.cwd(),path).split(sep).join('/')
        let contents=rev?git('show',rev+':'+file):readFileSync(path,'utf8')
        if(file==='app/scene.mjs')contents+='\nwindow.scene=()=>({gl,gpu,tex,frame,canvas})'
        if(file==='app/main.mjs')contents+='\nwindow.game=()=>({g,s,start,render})'
        return {contents,loader:file.endsWith('.json')?'json':'js'}
      })
    }}],
  })
  return result.outputFiles[0].contents
}

// Use the same input sequence and simulation time in both builds. A readback
// before and after each sample includes GPU completion and excludes warm-up.
function sample({mode,action,count,offset,capture=false}){
  const {canvas,gl,gpu,frame}=window.scene()
  window.game().start(mode)
  if(window.game().s.phase==='hand')document.querySelector('#ready').click()
  const {g,s,render}=window.game()
  const locked=action==='steady'||action==='low'||action==='chalk'
  const supportsLock='lockAim' in s
  Object.assign(s,{time:30,aim:0,guide:true,paths:false,holdView:false})
  if(locked)Object.assign(s,{lockAim:true,anchorYaw:0,orbit:0})
  if(action==='low')Object.assign(s,{pitch:.105,zoom:.72})
  if(action==='bar')Object.assign(s,{pitch:.138,zoom:.58})
  if(action==='close')Object.assign(s,{pitch:.12,zoom:.275})
  if(action==='gallery')Object.assign(s,{pitch:.205,zoom:.74})
  if(action==='masse')Object.assign(s,{elev:.92,side:.65})
  if(action==='far'){
    s.pitch=.49
    canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:2400,cancelable:true}))
  }
  if(action==='map')s.top=true
  if(action==='watch'||action==='roll')s.phase='roll'
  if(action==='roll'){
    g.sound=null
    g.shoot(.01,.9,0,0,0)
  }
  const pixel=new Uint8Array(4)
  const sync=()=>{
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    if(gl.getError() || gl.isContextLost())throw Error('WebGL failure')
  }
  function step(i){
    s.snap=true
    s.time+=1/60
    if(action==='chalk')s.chalkAt=s.time-((i%76+76)%76)/60
    if(action==='orbit')s.orbit=.68*Math.sin(i*.38)
    if(action==='gallery')s.orbit=i*2*Math.PI/count
    if(action==='bar'||action==='far'||action==='close')s.orbit=.22*Math.sin(i*.68)
    if(action==='aim'||action==='map'||action==='masse'||locked)s.aim=.023*Math.sin(i*.63)
    // Reproduce the same camera and stroke on revisions predating lock.
    // The ordinary follow and orbit scenarios never use this compensation.
    if(locked&&!supportsLock)s.orbit=-s.aim
    if(action==='roll')for(let j=0;j<6;j++)g.step()
    if(action==='watch')s.watchYaw=i*.11
    if(!render(g,s,1/60))throw Error('Missed frame')
  }
  for(let i=-3;i<0;i++)step(i+offset)
  sync()
  const {hits,repeats=0}=frame.base.stats
  let triangles=0,calls=0
  const start=performance.now()
  for(let i=0;i<count;i++){
    step(i+offset)
    triangles+=gpu.stats.triangles
    calls+=gpu.stats.calls
  }
  sync()
  if(capture){
    window.snapshot=new Uint8Array(canvas.width*canvas.height*4)
    gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,window.snapshot)
    if(gl.getError() || gl.isContextLost())throw Error('Frame capture failed')
  }
  return {ms:(performance.now()-start)/count,triangles:triangles/count,calls:calls/count,
    zoom:s.zoom,hits:frame.base.stats.hits-hits,repeats:(frame.base.stats.repeats||0)-repeats,
    cacheBytes:frame.base.stats.bytes}
}

async function open(browser,rev){
  const source=await bundle(rev)
  const page=await browser.newPage({viewport:{width,height}})
  // No animation-loop work or external server can overlap the measured frames.
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>1})
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/bundle.js')return route.fulfill({body:Buffer.from(source),contentType:'application/javascript'})
    if(path==='/')return route.fulfill({path:'app/index.html'})
    if(path==='/style.css'||path.startsWith('/assets/'))return route.fulfill({path:'app'+path})
    return route.abort()
  })
  await page.goto('http://127.0.0.1/')
  await page.waitForFunction(()=>document.querySelector('#loading').hidden||
    document.querySelector('#loading').classList.contains('failed'),null,{polling:200,timeout:180000})
  const settings=await page.evaluate(()=>{
    const loading=document.querySelector('#loading')
    if(!loading.hidden)throw Error(loading.textContent)
    const {gl,frame,canvas,tex}=window.scene()
    const info=gl.getExtension('WEBGL_debug_renderer_info')
    return {renderer:gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER),
      width:canvas.width,height:canvas.height,pixels:frame.pixels,hdr:frame.hdr,
      samples:frame.scale**2,anisotropy:tex.aniso}
  })
  assert.deepEqual([settings.width,settings.height],[width,height])
  // Capture in a separate run, with no readbacks on the timed path.
  // Intercept the binary transfer locally, just like the app resources.
  let data
  if(env.BENCH_VERIFY==='1')await page.route('**/__frame',route=>{
    data=route.request().postDataBuffer()
    return route.fulfill({body:'ok'})
  })
  async function grab(params){
    await page.evaluate(sample,{...params,capture:true})
    await page.evaluate(async()=>{
      await fetch('/__frame',{method:'POST',body:window.snapshot})
      window.snapshot=null
    })
    assert.equal(data.length,width*height*4)
    const pixels=data
    data=null
    return pixels
  }
  return {settings,page,grab}
}

function error(a,b){
  let max=0,sse=0,changed=0,overOne=0
  for(let i=0;i<a.length;i+=4){
    const r=a[i]-b[i],g=a[i+1]-b[i+1],bl=a[i+2]-b[i+2]
    const diff=Math.max(Math.abs(r),Math.abs(g),Math.abs(bl))
    if(diff>0)changed++
    if(diff>1)overOne++
    max=Math.max(max,diff)
    sse+=r*r+g*g+bl*bl
  }
  return {max,changed,overOne,rmse:Math.sqrt(sse/(width*height*3))}
}

const median=values=>{
  const sorted=values.map(v=>v.ms).sort((a,b)=>a-b),mid=sorted.length/2
  return (sorted[mid-1]+sorted[mid])/2
}
const browser=await chromium.launch({
  ...(env.CHROME_PATH?{executablePath:env.CHROME_PATH}:{channel:'chrome'}),
  args:['--disable-background-timer-throttling','--disable-backgrounding-occluded-windows',
    ...(env.BENCH_GL==='mesa'?['--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist']:[])],
})
try{
  const original=await open(browser,reference),current=await open(browser)
  assert.deepEqual(current.settings,original.settings,'Rendering quality must match')
  const {settings}=current
  const report={reference,settings,browser:browser.version(),rounds,frames,fixedFrames,rows:[]}
  console.log(reference,settings)
  mkdirSync('work/reports',{recursive:true})
  for(const mode of modes)for(const action of actions){
    const count=['map','roll','still','steady','low','chalk'].includes(action)?fixedFrames:frames
    const before=[],after=[]
    for(let i=0;i<rounds;i++){
      const params={mode,action,count,offset:i*count}
      const pair=[[original,before],[current,after]]
      if(i%2)pair.reverse()
      for(const [build,values] of pair)values.push(await build.page.evaluate(sample,params))
    }
    const baseMs=median(before),currentMs=median(after)
    const percent=(currentMs/baseMs-1)*100
    const row={mode,action,count,baseMs,currentMs,percent,before,after}
    report.rows.push(row)
    if(env.BENCH_VERIFY==='1'){
      const params={mode,action,count:action==='roll'?57:action==='gallery'?13:action==='chalk'?32:6,offset:action==='gallery'?4:0}
      row.pixels=error(await original.grab(params),await current.grab(params))
      console.log('  RGB',row.pixels)
      if(row.pixels.changed)process.exitCode=2
    }
    writeFileSync('work/reports/webgl-'+width+'x'+height+'.json',JSON.stringify(report,null,2))
    console.log(mode,action,baseMs.toFixed(2),'->',currentMs.toFixed(2),'ms',percent.toFixed(1)+'%')
    if(percent>0 && !process.exitCode)process.exitCode=1
  }
}finally{
  await browser.close()
}
