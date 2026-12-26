// Measure a real, isolated first visit, including HTML, CSS, JS and images.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const tag = process.argv[2] || 'current'
assert.match(tag, /^[a-zA-Z0-9-]+$/)
const host = '127.0.0.1', port = 18895, url = 'http://' + host + ':' + port
const proc = spawn(process.execPath, ['server.cjs'], {
  cwd: import.meta.dirname + '/dist', env: { ...process.env, PORT: port, HOST: host }, stdio: 'inherit'
})
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--mute-audio'] })
  mkdirSync('work/reports',{recursive:true})
  const report = []
  for (const rate of (process.env.LOCAL_ONLY ? [0] : [0,20])) {
    const context=await browser.newContext({viewport:{width:1366,height:768}})
    for(let run=0;run<2;run++){
      const page=await context.newPage(), errors=[], network=[]
      const cdp=await context.newCDPSession(page)
      await cdp.send('Network.enable')
      if(rate) await cdp.send('Network.emulateNetworkConditions',{
        offline:false, latency:40, downloadThroughput:rate*1e6/8, uploadThroughput:5e6/8
      })
      page.on('pageerror',e=>errors.push(e.message))
      page.on('console',m=>{if(m.type()==='error') errors.push(m.text().slice(0,1000))})
      page.on('request',r=>network.push(r.url()))
      await page.goto(url,{waitUntil:'commit'})
      await page.waitForFunction(()=>document.querySelector('#loading').hidden || document.querySelector('#loading.failed'), null,{timeout:120000})
      assert.deepEqual(errors,[])
      assert(await page.locator('#solo').isVisible())
      const ready = await page.evaluate(()=>performance.now())
      await wait(350)
      const row=await page.evaluate(()=>{
        const gl=document.querySelector('canvas').getContext('webgl2')
        const info=gl.getExtension('WEBGL_debug_renderer_info')
        const items=['navigation','resource'].flatMap(type=>performance.getEntriesByType(type))
          .filter(e=>e.name.startsWith(location.origin)).map(e=>({file:new URL(e.name).pathname,wire:e.transferSize,body:e.encodedBodySize,finish:Math.round(e.responseEnd)}))
        return {items, transfer:items.reduce((n,i)=>n+i.wire,0), gpu:info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), scene:document.querySelector('#loadStatus small').textContent}
      })
      Object.assign(row,{name:run?'warm':'cold',mbps:rate||'local',readyMs:Math.round(ready)})
      console.log(row.name,row.mbps,row.readyMs,row.transfer,row.scene,row.gpu)
      assert(!network.some(s=>s.includes('/music/')))
      if(process.env.MAX_FIRST_BYTES && !run) assert(row.transfer <= +process.env.MAX_FIRST_BYTES)
      await page.screenshot({path:'work/reports/'+tag+'-menu.jpg',quality:94})
      await page.click('#solo'); await page.click('#eight')
      await page.waitForSelector('body[data-stage=aim]')
      await page.waitForTimeout(700)
      row.musicRequests=network.filter(s=>s.includes('/music/')).length
      if(process.env.MAX_FIRST_BYTES)assert.equal(row.musicRequests,0)
      assert.deepEqual(errors,[])
      report.push(row)
      writeFileSync('work/reports/'+tag+'-network.json',JSON.stringify(report,null,2))
      await page.close()
    }
    await context.close()
  }
} finally {
  proc.kill()
  await browser?.close()
}
