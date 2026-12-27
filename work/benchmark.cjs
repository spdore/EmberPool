const fs = require('node:fs')
const assert = require('node:assert/strict')

// Measure GPU throughput separately, including a readback of the last frame.
function profile() {
  const {gl,gpu,deck,room,frame,tex,cue}=inspectScene()
  const {g,s,render}=debugGame()
  const pixel=new Uint8Array(4)
  const sync=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
  function step(i) {
    s.orbit=.32*Math.sin(.038*i)
    s.snap=true
    render(g,s,.005)
  }
  for(let i=0;i<12;i++)step(i)
  sync()
  const start=performance.now()
  const count=128
  for(let i=0;i<count;i++)step(i)
  sync()
  const dt=(performance.now()-start)/count
  const groups=[...Object.values(deck),...Object.values(room).flat(),cue]
  return {
    ms:+dt.toFixed(3),fps:Math.round(1000/dt),
    calls:gpu.stats.calls+1,tris:gpu.stats.triangles+1,instances:gpu.stats.instances,
    meshBytes:groups.reduce((s,m)=>s+(m?.bytes||0),0),frameBytes:frame.bytes,
    mapBytes:Object.values(tex.maps).reduce((s,m)=>s+m.bytes,0)
  }
}
// Count game renders, not display-refresh callbacks. All camera and shot
// updates go through the same animation loop as a normal match.
async function runMatch(mode, action, duration) {
  debugGame().start(mode)
  if (debugGame().s.phase === 'hand') document.querySelector('#ready').click()
  const { s, fire, rotateAim, zoomLimits } = debugGame()
  if (s.phase !== 'aim') throw Error('Benchmark must start at the table')
  const { gl, frame } = inspectScene()
  const original = frame.finish
  const stamps = []
  let resolved = false
  let when = 0
  let count = 0
  let phases = {}
  const locked=action==='steady'||action==='low'
  const supportsLock='lockAim' in s
  const anchor=s.aim
  s.lockAim=locked
  if(locked)Object.assign(s,{anchorYaw:anchor,orbit:0,snap:true})
  if(action==='low')Object.assign(s,{pitch:.105,zoom:.72})
  if (action === 'map') s.top = true
  if (action === 'bar') Object.assign(s, { pitch: 0.138, zoom: 0.58, orbit: 0.27, snap: true })
  if (action === 'gallery') Object.assign(s, { pitch: 0.205, zoom: 0.74, snap: true })
  if (action === 'masse') Object.assign(s, { elev: 0.92, side: 0.65, power: 0.61, snap: true })
  if (action === 'roll') s.power = 0.85
  if (action === 'duel') s.power = 0.05
  if (action === 'far') Object.assign(s, { pitch: 0.49, zoom: zoomLimits.far, snap: true })
  if (action === 'close') Object.assign(s, { pitch: 0.12, zoom: zoomLimits.near, snap: true })
  const start = performance.now()
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Animation loop stalled')), duration + 9000)
    frame.finish = function (...args) {
      original(...args)
      const now = performance.now()
      if (action === 'orbit') s.orbit = 0.74 * Math.sin((now - start) * 0.0013)
      if (action === 'bar') s.orbit = 0.27 * Math.sin((now - start) * 0.0017)
      if (action === 'gallery') s.orbit = ((now - start - 720) * 2 * Math.PI) / duration
      if (action === 'aim' || action === 'masse')
        rotateAim(0.024 * Math.sin((now - start) * 0.0031) - s.aim)
      if(locked){
        rotateAim(anchor+0.024*Math.sin((now-start)*0.0031)-s.aim)
        if(!supportsLock)s.orbit=anchor-s.aim
      }
      if (action === 'map') rotateAim(0.13 * Math.sin((now - start) * 0.0021) - s.aim)
      if (action === 'far' || action === 'close') s.orbit = 0.22 * Math.sin((now - start) * 0.002)
      if (now - start > 720 && !when) {
        when = now
        if (action === 'roll' || action === 'duel') fire()
      }
      if (!when) return
      if (action === 'duel' && s.phase === 'cpu' && !s.waiting && debugGame().opponent)
        resolved = true
      count++
      phases[s.phase] = (phases[s.phase] || 0) + 1
      stamps.push(now)
      if (now - when >= duration) {
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
        frame.finish = original
        clearTimeout(timeout)
        resolve()
      }
    }
  }).finally(() => {
    frame.finish = original
  })
  const elapsed = performance.now() - when
  if (action === 'duel' && !resolved) throw Error('Worker did not play')
  if (['roll', 'duel'].includes(action) && !phases.roll) throw Error('Shot did not run')
  const ms = stamps
    .slice(1)
    .map((x, i) => x - stamps[i])
    .sort((a, b) => a - b)
  const pct = (q) => +(ms[Math.floor((ms.length - 1) * q)] || 0).toFixed(2)
  return {
    mode,
    action,
    fps: +((count * 1000) / elapsed).toFixed(1),
    p50: pct(0.5),
    p95: pct(0.95),
    p99: pct(0.99),
    max: pct(1),
    count,
    phases,
    lost: gl.isContextLost(),
  }
}
module.exports = async ({ win, w, wait }) => {
  assert(!win.isVisible())
  const read = (fn, ...args) =>
    w.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')', true)
  const write = (data) => fs.appendFileSync('work/test.log', '\n' + JSON.stringify(data) + '\n')
  const info = process.env.FRAME_BENCH
  const [width, height] = (process.env.BENCH_RES || '2560x1440').split('x').map(Number)
  const dpi = await w.executeJavaScript('devicePixelRatio')
  const x = Math.round(width / dpi),
    y = Math.round(height / dpi)
  win.setContentSize(x, y)
  await wait(350)
  const [vw, vh] = await w.executeJavaScript('[innerWidth,innerHeight]')
  write({ requested: [x, y], client: [vw, vh], reported: win.getContentSize() })
  if (vw !== x || vh !== y) win.setContentSize(2 * x - vw, 2 * y - vh)
  await wait(300)
  const result = await read(() => {
    debugGame().start('eight')
    const { gl, frame, canvas } = inspectScene()
    const { width, height } = canvas
    return {
      width,
      height,
      scale: frame.scale,
      visibility: document.visibilityState,
      antialias: frame.scale**2, hdr:frame.hdr, aniso:inspectScene().tex.aniso,
    }
  })
  write(result)
  assert.deepEqual([result.width, result.height, result.scale], [width, height, 2])
  if(info==='cost')return await require('./render-cost.cjs')(w)
  result.runs = []
  if (info !== 'match') {
    result.engine = await read(profile)
    write(result.engine)
  }
  if (info !== 'profile') {
    for (const mode of (process.env.GAME_MODES || 'eight,sn').split(',')) {
      for (const action of (process.env.GAME_ACTIONS || 'aim,orbit,map,roll').split(',')) {
        const row = await read(runMatch, mode, action, Number(process.env.BENCH_MS || 2100))
        row.after = require('./gpu.cjs')()
        result.runs.push(row)
        write(row)
        assert(!row.lost)
      }
    }
  }
  fs.writeFileSync('work/frames.json', JSON.stringify(result, null, 2))
}
