import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const local = !process.argv[2]
const url = process.argv[2] || 'http://127.0.0.1:18895'
const server = local && spawn(process.execPath,['server.cjs'],{cwd:import.meta.dirname+'/dist',
  env:{...process.env,HOST:'127.0.0.1',PORT:'18895'},windowsHide:true})
const [width,height] = (process.env.METER_SIZE||'1440x900').split('x').map(Number)
const browser = await chromium.launch({channel:'chrome',args:['--disable-backgrounding-occluded-windows']})
const page = await browser.newPage({viewport:{width,height}})
const errors=[]
const blockedThirdParty=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('console',e=>{
  const text=e.text()
  // Some edge proxies inject their own analytics. Keep the original
  // script policy and report this separately from blocked game scripts.
  if(!local && text.startsWith("Loading the script 'https://static.cloudflareinsights.com/beacon.min.js")
      && text.includes('violates the following Content Security Policy directive')) {
    blockedThirdParty.push('External analytics blocked by script-src')
  } else if(e.type()==='error' || /WebGL: INVALID/.test(text))errors.push(text.slice(0,180))
})
const samples=[]
try{
  await page.addInitScript(()=>{
    const t=window.probeStats={draws:0,issued:0,completed:0,pending:0,depth:0,empty:0,rate:0,
      display:0,frames:0,active:false}
    const proto=WebGL2RenderingContext.prototype
    const seen = new Set()
    const intervals=window.readings=[]
    addEventListener('DOMContentLoaded',()=>{
      const meter=document.querySelector('#fps')
      new MutationObserver(()=>{
        if(!meter.hidden && Number(meter.textContent)>0)
          intervals.push({time:performance.now(),fps:Number(meter.textContent),count:t.completed})
      }).observe(meter,{childList:true})
    })
    let draws=0
    for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      const old=proto[name]
      proto[name]=function(...args){draws++;t.draws++;return old.apply(this,args)}
    }
    const submit=proto.fenceSync,wait=proto.clientWaitSync,release=proto.deleteSync
    proto.fenceSync=function(...args){
      const sync=submit.apply(this,args)
      if(sync){
        if(!draws)t.empty++
        draws=0
        seen.add(sync)
        t.issued++
        t.pending=seen.size
        t.depth=Math.max(t.depth,t.pending)
      }
      return sync
    }
    proto.clientWaitSync=function(...args){
      const status=wait.apply(this,args)
      if(status===this.ALREADY_SIGNALED||status===this.CONDITION_SATISFIED){
        if(seen.delete(args[0]))t.completed++
        t.pending=seen.size
      }
      return status
    }
    proto.deleteSync=function(sync){seen.delete(sync);t.pending=seen.size;return release.call(this,sync)}
    function display(){t.frames++;requestAnimationFrame(display)}
    requestAnimationFrame(display)
  })
  await page.goto(url,{timeout:60000})
  await page.waitForSelector('#solo')
  await page.click('#solo')
  await page.click('#skill')
  await page.waitForSelector('body[data-stage="aim"]')
  await page.waitForTimeout(850)
  await page.keyboard.press('p')
  await page.waitForFunction(()=>+document.querySelector('#fps').textContent>0)
  const snapshot=()=>page.evaluate(()=>{
    const meter=document.querySelector('#fps'),gl=document.querySelector('canvas').getContext('webgl2')
    return {...probeStats,t:performance.now(),rate:Number(meter.textContent),label:meter.dataset.rate,
      gl:gl.getError(),width:gl.drawingBufferWidth,height:gl.drawingBufferHeight}
  })
  async function sample(action){
    const a=await snapshot()
    await page.waitForTimeout(2450)
    const b=await snapshot()
    const rate=k=>Math.round((b[k]-a[k])*1000/(b.t-a.t))
    const stats={action,measured:rate('completed'),callback:rate('frames'),last:b.rate,
      label:b.label,empty:b.empty,depth:b.depth,gl:b.gl,draws:rate('draws'),size:[b.width,b.height]}
    console.log(stats)
    samples.push(stats)
    assert.equal(b.gl,0)
    assert.match(b.label,/GPU FPS/)
    assert(b.completed>a.completed && b.rate>0)
    assert.equal(b.empty,0)
    assert(b.depth>0 && b.depth<=2)
  }
  await sample('aim')
  const readings=await page.evaluate(()=>window.readings)
  assert(readings.length>=3)
  for(let i=1;i<readings.length;i++){
    const current=readings[i],prev=readings[i-1]
    const actual=(current.count-prev.count)*1000/(current.time-prev.time)
    assert(Math.abs(current.fps-actual)<=Math.max(3,actual*.06),'Counter must match completed frames')
  }
  console.log('Verified displayed intervals',readings.map(r=>r.fps))
  await page.screenshot({path:'work/reports/'+(local?'local':'public')+'-gpu.png'})
  await page.keyboard.press('Escape')
  await page.waitForSelector('#settings')
  await page.waitForTimeout(200)
  const paused=await snapshot()
  await page.waitForTimeout(300)
  assert.equal((await snapshot()).issued,paused.issued)
  assert.equal(paused.pending,0)
  await page.keyboard.press('Escape')
  await page.waitForSelector('#settings',{state:'hidden'})
  await page.keyboard.press('1')
  await page.click('#fire')
  await page.waitForSelector('body[data-stage="roll"]')
  await sample('roll')
  await page.setViewportSize({width:1197,height:723})
  await page.waitForTimeout(900)
  const resized=await snapshot()
  assert.equal(resized.width,1197)
  assert.equal(resized.height,723)
  assert.equal(resized.gl,0)
  await page.keyboard.press('p')
  await page.waitForTimeout(150)
  const done=await snapshot()
  assert.equal(done.pending,0)
  assert.equal(await page.locator('#fps').isVisible(),false)
  await page.waitForTimeout(250)
  assert.equal((await snapshot()).issued,done.issued)
  assert.deepEqual(errors,[])
  console.log('GPU completions, pause, resize, shutdown passed')
} finally {
  fs.mkdirSync('work/reports',{recursive:true})
  fs.writeFileSync('work/reports/'+(local?'local':'public')+'-meter-'+width+'.json',JSON.stringify({samples,errors,blockedThirdParty},null,2))
  await browser.close()
  if(server)server.kill()
}
