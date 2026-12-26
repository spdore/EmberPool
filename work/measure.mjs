import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import gpu from './gpu.cjs'

// Exercise the actual ASAR via its normal controls. No test scene, scene
// handles, screenshot capture, timers or display sync in the render loop.
const profile = path.resolve('work/measure')
const exe = path.resolve(process.argv[2] || 'release/余烬台球/余烬台球.exe')
const duration = Number(process.env.BENCH_MS || 6000)
const [width, height] = (process.env.BENCH_RES || '2560x1440').split('x').map(Number)
const zoom = Number(process.env.REVIEW_DPI || 1.5)
const idle = gpu()
const app = await electron.launch({
  executablePath: exe,
  args: [
    '--offscreen-check',
    '--measure-frames',
    '--force-device-scale-factor=1',
    '--user-data-dir=' + profile,
  ],
  timeout: 90000,
})

async function measure(ms) {
  const canvas = document.querySelector('canvas')
  const gl = canvas.getContext('webgl2')
  const original = gl.flush
  const readback = new Uint8Array(4)
  const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, readback)
  const stamps = []
  const phases = {}
  const fps = document.querySelector('#fps')
  const report = []
  let t0, end
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('No completed frame')), ms + 9000)
      // The game flushes once per completed render. Count those submissions,
      // then wait for the final GPU result before calculating elapsed time.
      gl.flush = function () {
        original.call(gl)
        if (!t0) {
          finish()
          t0 = performance.now()
          return
        }
        const now = performance.now()
        stamps.push(now)
        const phase = document.body.dataset.stage
        phases[phase] = (phases[phase] || 0) + 1
        const reading = Number(fps.textContent)
        if (reading > 0 && report.at(-1) !== reading && now - t0 > 700) report.push(reading)
        if (now - t0 >= ms) {
          finish()
          end = performance.now()
          clearTimeout(timeout)
          resolve()
        }
      }
    })
  } finally {
    delete gl.flush
  }
  if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw Error('Graphics context error')
  const delta = stamps.map((t, i) => t - (stamps[i - 1] || t0)).sort((a, b) => a - b)
  const pct = (q) => +delta[Math.floor(q * (delta.length - 1))].toFixed(2)
  const elapsed = end - t0
  return {
    fps: +((1000 * stamps.length) / elapsed).toFixed(1),
    frames: stamps.length,
    ms: +elapsed.toFixed(2),
    p50: pct(0.5),
    p95: pct(0.95),
    p99: pct(0.99),
    max: pct(1),
    phases,
    readings: report,
  }
}
try {
  const w = await app.firstWindow()
  const errors = []
  w.on('pageerror', (e) => errors.push(String(e)))
  w.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const meta = await app.evaluate(async ({ app, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    return {
      hidden: !win.isVisible(),
      profile: app.getPath('userData'),
      version: app.getVersion(),
      gpu: (await app.getGPUInfo('complete')).auxAttributes.glRenderer,
      switches: ['disable-frame-rate-limit', 'disable-gpu-vsync'].map((k) =>
        app.commandLine.hasSwitch(k),
      ),
    }
  })
  assert.equal(path.resolve(meta.profile), profile)
  meta.beforeLaunch = idle
  delete meta.profile
  assert(meta.hidden && meta.switches.every(Boolean))
  await w.waitForFunction(() => document.querySelector('#loading')?.hidden, null, {
    timeout: 85000,
  })
  let x = width,
    y = height
  for (let i = 0; i < 4; i++) {
    await app.evaluate(
      ({ BrowserWindow }, [x, y, z]) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.webContents.setZoomFactor(z)
        win.setContentSize(x, y)
      },
      [x, y, zoom],
    )
    await w.waitForTimeout(420)
    const [cw, ch, dpi] = await w.evaluate(() => {
      const c = document.querySelector('canvas')
      return [c.width, c.height, devicePixelRatio]
    })
    meta.display = [cw, ch]
    meta.dpi = dpi
    if (cw === width && ch === height) break
    x += width - cw
    y += height - ch
  }
  assert.deepEqual(meta.display, [width, height])
  // Observe a normal game frame before sampling. Never infer resolution
  // from the window alone or keep instrumentation in the release.
  meta.viewports = await w.evaluate(async () => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    const original = gl.viewport
    const sizes = new Set()
    try {
      gl.viewport = function (x, y, w, h) {
        sizes.add(w + 'x' + h)
        original.call(gl, x, y, w, h)
      }
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
      return [...sizes]
    } finally {
      delete gl.viewport
    }
  })
  assert(meta.viewports.includes(width + 'x' + height))
  assert(meta.viewports.includes(width * 2 + 'x' + height * 2))
  console.log(JSON.stringify(meta))
  const output = { meta, runs: [] }
  const extended = !!process.env.EXTENDED_CHECK
  const capture = async (name) => {
    if (!process.env.CAPTURE_FPS) return
    // Outside timed samples, capture the entire physical client area.
    const bytes = await app.evaluate(
      async ({ BrowserWindow }, [width, height]) => {
        const win = BrowserWindow.getAllWindows()[0]
        if (win.isVisible()) throw Error('Measurement window was shown')
        const pic = await win.webContents.capturePage(
          { x: 0, y: 0, width, height },
          { stayHidden: true },
        )
        return pic.toPNG().toString('base64')
      },
      [width, height],
    )
    const png = Buffer.from(bytes, 'base64')
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height])
    fs.writeFileSync('work/' + name + '.png', png)
  }
  const key = (k) => w.keyboard.press(k)
  const click = (s) => w.locator(s).click({ timeout: 12000 })
  const aim = () =>
    w.waitForSelector('body[data-stage="aim"]', { state: 'attached', timeout: 15000 })
  const run = async (mode, action, ms = duration) => {
    const row = { mode, action, ...(await w.evaluate(measure, ms)) }
    row.after = gpu()
    assert(row.readings.length)
    console.log(JSON.stringify(row))
    output.runs.push(row)
    fs.writeFileSync(
      extended ? 'work/extended.json' : 'work/packaged-frames.json',
      JSON.stringify(output, null, 2),
    )
    return row
  }
  await key('F3')
  for (const mode of ['eight', 'snooker']) {
    await click('#' + mode)
    if (mode === 'snooker') await click('#ready')
    await aim()
    await w.waitForTimeout(1200)
    const steer = async (action, dir) => {
      await w.keyboard.down('Shift')
      await w.keyboard.down(dir)
      await w.waitForTimeout(420)
      await run(mode, action)
      await w.keyboard.up(dir)
      await w.keyboard.up('Shift')
    }
    const cx = Math.floor(width / (2 * zoom)),
      cy = Math.floor(height / (2 * zoom))
    if (extended) {
      await w.mouse.move(cx, cy)
      await w.mouse.wheel(0, 900)
      await w.waitForTimeout(560)
      await steer('far', 'ArrowRight')
      await capture(mode + '-far')
      await w.mouse.wheel(0, -900)
      await w.waitForTimeout(100)
      await w.mouse.wheel(0, -900)
      await w.waitForTimeout(560)
      await steer('close', 'ArrowLeft')
      await capture(mode + '-near')
      await key('r')
      await w.keyboard.down('d')
      await w.waitForTimeout(560)
      await w.keyboard.up('d')
      await w.locator('#elevation').evaluate((el) => {
        el.value = 53
        el.dispatchEvent(new Event('input', { bubbles: true }))
      })
      assert.equal(await w.locator('#lift output').textContent(), '53°')
      await steer('masse', 'ArrowRight')
      await capture(mode + '-masse')
      await key('x')
    } else await steer('aim', 'ArrowRight')
    await w.mouse.move(cx, cy)
    await w.mouse.down({ button: 'right' })
    await w.mouse.move(cx + 42, cy - 126, { steps: 6 })
    await w.mouse.up({ button: 'right' })
    await w.mouse.wheel(0, -546)
    await w.waitForTimeout(600)
    await steer('bar', 'ArrowLeft')
    // Capture evidence only outside the timed sections.
    await capture(mode + '-meter')
    if (extended) {
      await key('Escape')
      await click('#settings .back')
      continue
    }
    await key('r')
    await key('v')
    await steer('map', 'ArrowRight')
    await key('v')
    await key('r')
    await w.waitForTimeout(500)
    await key('Enter')
    const result = await run(mode, 'strike', Math.max(duration, 6500))
    assert(result.phases.roll)
    await key('Escape')
    await click('#settings .back')
  }
  assert.deepEqual(errors, [])
  console.log('Packaged render checks passed')
} finally {
  await app.close().catch(() => {})
}
