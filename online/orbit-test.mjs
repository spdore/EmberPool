// Exercise a real right-button drag. Briefly delay animation callbacks to
// reach the slow-frame path on fast machines. Remove the delay before timing.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'

const local=!process.argv[2]
const url=process.argv[2]||'http://127.0.0.1:18896'
const server=local && spawn(process.execPath,['server.cjs'],{cwd:import.meta.dirname+'/dist',
  env:{...process.env,HOST:'127.0.0.1',PORT:'18896'},windowsHide:true})
const [width,height]=(process.env.METER_SIZE||'1440x900').split('x').map(Number)
let browser
try{
  browser=await chromium.launch({channel:'chrome',args:['--disable-backgrounding-occluded-windows']})
  const page=await browser.newPage({viewport:{width,height}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(/GL_INVALID|INVALID_|WebGL:.*ERROR/.test(e.text()))errors.push(e.text())})
  await page.addInitScript(()=>{
    const api=WebGL2RenderingContext.prototype
    const upload=api.bufferSubData,wait=api.clientWaitSync
    const stats=window.orbitStats={moves:0,temporal:0,full:0,completed:0}
    let lastX
    api.bufferSubData=function(target,offset,data,...rest){
      if(target===this.UNIFORM_BUFFER && offset===0){
        if(data[0]!==lastX)stats.moves++
        lastX=data[0]
        if(data[7]!==0)stats.temporal++
        else stats.full++
      }
      return upload.call(this,target,offset,data,...rest)
    }
    api.clientWaitSync=function(...args){
      const status=wait.apply(this,args)
      if(status===this.ALREADY_SIGNALED || status===this.CONDITION_SATISFIED)stats.completed++
      return status
    }
    const next=requestAnimationFrame.bind(window)
    window.requestAnimationFrame=fn=>next(t=>window.delayOrbit?setTimeout(()=>fn(performance.now()),35):fn(t))
    const rotate=t=>{
      if(window.orbiting)window.dispatchEvent(new PointerEvent('pointermove',{
        pointerId:1,buttons:2,clientX:Math.round(innerWidth*(.5+.25*Math.sin(t/670))),
        clientY:Math.round(innerHeight*.5+45*Math.cos(t/500))}))
      next(rotate)
    }
    next(rotate)
  })
  const snapshot=()=>page.evaluate(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2')
    return {...orbitStats,time:performance.now(),error:gl.getError(),size:[gl.drawingBufferWidth,gl.drawingBufferHeight]}
  })
  async function measure(name){
    const a=await snapshot()
    await page.waitForTimeout(2400)
    const b=await snapshot()
    const rate=k=>Math.round(1000*(b[k]-a[k])/(b.time-a.time))
    assert.deepEqual(b.size,[width,height])
    assert.equal(b.error,0)
    assert(b.completed>a.completed && b.moves>a.moves)
    console.log(name,{completed:rate('completed'),cameraChanges:rate('moves'),temporal:rate('temporal'),size:b.size})
    return b.temporal-a.temporal
  }
  await page.goto(url,{timeout:60000})
  await page.click('#solo')
  await page.click('#skill')
  await page.waitForSelector('body[data-stage=aim]')
  await page.mouse.move(width/2,height/2)
  await page.mouse.down({button:'right'})
  await page.keyboard.press('p')
  await page.waitForFunction(()=>Number(document.querySelector('#fps').textContent)>0)
  await page.evaluate(()=>window.orbiting=true)
  await page.waitForTimeout(500)
  await measure('Unpaced camera')
  await page.keyboard.press('p')
  const before=await snapshot()
  await page.evaluate(()=>window.delayOrbit=true)
  await page.waitForFunction(n=>orbitStats.temporal>n+4,before.temporal,{timeout:10000})
  await page.evaluate(()=>window.delayOrbit=false)
  await page.waitForTimeout(500)
  await page.keyboard.press('p')
  await page.waitForTimeout(650)
  assert(await measure('Camera after sustained frame misses')>0)
  await page.evaluate(()=>window.orbiting=false)
  await page.mouse.up({button:'right'})
  await page.waitForTimeout(1700)
  const stopped=await snapshot()
  await page.waitForTimeout(500)
  const after=await snapshot()
  assert.equal(after.temporal,stopped.temporal)
  assert(after.full>stopped.full)
  await page.keyboard.press('p')
  await page.setViewportSize({width:1197,height:723})
  await page.keyboard.press('v')
  await page.waitForTimeout(450)
  const map=await snapshot()
  assert.deepEqual(map.size,[1197,723])
  assert.equal(map.error,0)
  assert.equal(map.temporal,after.temporal)
  assert.deepEqual(errors,[])
  console.log('Drag, pressure, settling, resize and overhead passed')
}finally{
  await browser?.close()
  if(server)server.kill()
}
