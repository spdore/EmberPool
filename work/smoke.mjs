import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import assert from 'node:assert/strict'
const exe = path.resolve(process.argv[2] || 'release/余烬台球/余烬台球.exe')
const app = await electron.launch({
  executablePath: exe,
  args: ['--offscreen-check', '--user-data-dir=' + path.resolve('work/profile')],
  timeout: 85000,
})
try {
  const errors = []
  const w = await app.firstWindow()
  assert.equal(
    path.resolve(await app.evaluate(({ app }) => app.getPath('userData'))),
    path.resolve('work/profile'),
  )
  assert.equal(
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()),
    false,
  )
  w.on('pageerror', (e) => errors.push(String(e)))
  w.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const click = (s) => w.locator(s).click({ timeout: 12000 })
  const wait = (ms) => w.waitForTimeout(ms)
  const view = async (name) => {
    await wait(400)
    await w.screenshot({ path: 'work/' + name + '.png' })
  }
  const key = (code) => w.keyboard.press(code)
  const stage = (name) =>
    w.waitForSelector('body[data-stage="' + name + '"]', { timeout: 85000, state: 'attached' })
  const stages = []
  await stage('menu')
  await w.locator('#loading').waitFor({ state: 'hidden', timeout: 85000 })
  assert.equal(await w.title(), '余烬台球 · Ember 2.0')
  if (process.env.CHECK_UPGRADE) {
    // Exercise both legacy preferences in the isolated test profile only.
    for (const legacy of ['true', 'false']) {
      await w.evaluate((v) => {
        localStorage.setItem('trace', v)
        localStorage.setItem('guide', 'false')
        localStorage.setItem('vol', '37')
      }, legacy)
      await w.reload()
      await stage('menu')
      await w.locator('#loading').waitFor({ state: 'hidden', timeout: 85000 })
      assert.equal(await w.locator('#volume').inputValue(), '37')
      assert.equal(await w.locator('#guide').isChecked(), false)
      assert.equal(await w.locator('#path').count(), 0)
      await key('p')
      assert.equal(await w.evaluate(() => localStorage.getItem('trace')), legacy)
    }
    await w.evaluate(() => {
      for (const key of ['trace', 'guide', 'vol']) localStorage.removeItem(key)
    })
    await w.reload()
    await stage('menu')
    await w.locator('#loading').waitFor({ state: 'hidden', timeout: 85000 })
    console.log('Legacy preferences ignored, volume and guides preserved')
  }
  assert.equal(await w.locator('#path').count(), 0)
  assert.doesNotMatch(await w.locator('#settings').textContent(), /路径追踪/)
  console.log('menu loaded', await w.title())
  await view('lobby')
  await click('#eight')
  await stage('aim')
  await view('eight')
  // Sample the composited window, including the canvas, outside the HUD.
  // WebGL readPixels can still succeed while a swap image appears black.
  async function feltVisible() {
    const rgba = await app.evaluate(async ({BrowserWindow}) => {
      const win = BrowserWindow.getAllWindows()[0]
      const [width,height] = win.getContentSize()
      const img = await win.webContents.capturePage({
        x:Math.round(width * .37), y:Math.round(height * .59), width:4, height:4,
      })
      return [...img.toBitmap().slice(0,4)]
    })
    assert.ok(rgba[1]>15 && rgba[1]>rgba[2], 'Expected visible felt in the composed frame: '+rgba)
  }
  await feltVisible()
  assert.equal(await w.locator('#fps').isVisible(), false)
  await key('P')
  await w.waitForFunction(() => Number(document.querySelector('#fps').textContent) > 0)
  assert.equal(await w.locator('#fps').isVisible(), true)
  await view('counter')
  await feltVisible()
  await w.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    const flush = gl.flush
    window.testFrames = 0
    gl.flush = function () {
      window.testFrames++
      flush.call(gl)
    }
  })
  await key('Escape')
  await w.locator('#settings').waitFor({ state: 'visible' })
  await wait(250)
  const paused = await w.evaluate(() => window.testFrames)
  await wait(350)
  assert.equal(await w.evaluate(() => window.testFrames), paused)
  await key('Escape')
  await w.locator('#settings').waitFor({ state: 'hidden' })
  await w.waitForFunction((n) => window.testFrames >= n + 3, paused, { timeout: 9000 })
  await w.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    delete gl.flush
    delete window.testFrames
  })
  console.log('P, pause and render resume OK')
  await key('F3')
  assert.equal(await w.locator('#fps').isVisible(), false)
  await wait(220)
  await feltVisible()
  const previousPreference = await w.evaluate(() => localStorage.getItem('trace'))
  await key('p')
  assert.equal(await w.locator('#fps').isVisible(), true)
  await key('p')
  assert.equal(await w.locator('#fps').isVisible(), false)
  assert.equal(await w.evaluate(() => localStorage.getItem('trace')), previousPreference)
  const canvas = w.locator('canvas')
  const sz = await canvas.boundingBox()
  await w.mouse.click(sz.width * 0.405, sz.height * 0.534)
  await wait(660)
  await view('tapAim')
  await w.mouse.move(sz.width * 0.55, sz.height * 0.56)
  await w.mouse.wheel(0, -480)
  await wait(630)
  await view('wheelAim')
  await key('v')
  await wait(270)
  await w.mouse.move(sz.width * 0.63, sz.height * 0.49)
  await w.mouse.wheel(0, -510)
  await wait(340)
  await w.mouse.down({ button: 'right' })
  await w.mouse.move(sz.width * 0.67, sz.height * 0.53, { steps: 5 })
  await w.mouse.up({ button: 'right' })
  await view('wheelTop')
  await key('r')
  await wait(190)
  await w.mouse.click(sz.width * 0.71, sz.height * 0.4815)
  await key('v')
  await key('r')
  assert.equal(await w.locator('body').getAttribute('data-stage'), 'aim')
  console.log('Single renderer, click, zoom, pan, reset OK')
  const fine = () => w.locator('#fine').getAttribute('aria-pressed')
  assert.equal(await fine(), 'false')
  await click('#fine')
  assert.equal(await fine(), 'true')
  await key('f')
  assert.equal(await fine(), 'false')
  await w.keyboard.down('Shift')
  assert.equal(await fine(), 'true')
  await w.keyboard.up('Shift')
  assert.equal(await fine(), 'false')
  await click('#chalk')
  await view('chalking')
  await wait(1150)
  await key('c')
  await wait(1300)
  assert((await w.locator('#chalk').getAttribute('title')).includes('100%'))
  await key('ArrowRight')
  await key('ArrowLeft')
  await key('v')
  await key('f')
  const moveAim = async (dx) => {
    await w.mouse.move(570, 321)
    await w.mouse.down()
    await w.mouse.move(570 + dx, 321, { steps: 6 })
    await w.mouse.up()
  }
  await moveAim(100)
  await view('fineAim')
  await moveAim(-100)
  await click('#coarse')
  await key('v')
  assert.equal(await fine(), 'false')
  console.log('Precision, temporary shift and chalk OK')
  const left = await w.locator('#spin').boundingBox()
  await w.mouse.click(left.x + left.width * 0.635, left.y + left.height * 0.5)
  assert((await w.locator('#spin em').evaluate((el) => parseFloat(el.style.left))) > 55)
  const lift = await w.locator('#lift').boundingBox()
  await w.mouse.click(lift.x + lift.width * 0.47, lift.y + lift.height * 0.39)
  const deg = parseFloat(await w.locator('#lift output').innerText())
  assert(deg > 32 && deg < 57)
  await key('x')
  await w.mouse.move(620, 470)
  await w.mouse.down({ button: 'right' })
  await w.mouse.move(820, 398, { steps: 6 })
  await w.mouse.up({ button: 'right' })
  await view('orbit')
  await key('r')
  await key('Escape')
  await w.locator('#settings').waitFor({ timeout: 3000 })
  await key('Escape')
  await w.locator('#settings').waitFor({ state: 'hidden', timeout: 3000 })
  await key('v')
  await wait(300)
  await w.keyboard.down('d')
  await wait(690)
  await w.keyboard.up('d')
  await w.keyboard.down('e')
  await wait(1050)
  await w.keyboard.up('e')
  console.log('raised cue', await w.locator('#lift output').innerText())
  await view('curve')
  await key('x')
  await key('v')
  await key('r')
  await key('Enter')
  await stage('roll')
  await wait(600)
  await view('action')
  for (let i = 0; i < 240; i++) {
    const st = await w.locator('body').getAttribute('data-stage')
    if (stages.at(-1) !== st) {
      console.log(st)
      stages.push(st)
    }
    if (st === 'cpu') {
      await view('robot')
      break
    }
    if (st === 'aim' || st === 'hand') break
    await wait(80)
  }
  assert(stages.includes('cpu') || stages.includes('aim'))
  await key('Escape')
  await w.locator('#settings').waitFor({ timeout: 4500 })
  await click('summary')
  await view('keys')
  for (const [x, y] of [
    [940, 610],
    [1440, 900],
  ]) {
    await app.evaluate(
      ({ BrowserWindow }, v) => BrowserWindow.getAllWindows()[0].setContentSize(...v),
      [x, y],
    )
    await wait(350)
    const fits = await w.evaluate(() =>
      ['#pausemenu', 'dl', '#quit'].map((v) => {
        const r = document.querySelector(v).getBoundingClientRect()
        return {
          v,
          x: r.left,
          y: r.top,
          r: r.right,
          b: r.bottom,
          ok:
            r.left >= -0.5 &&
            r.top >= -0.5 &&
            r.bottom <= innerHeight + 0.5 &&
            r.right <= innerWidth + 0.5,
        }
      }),
    )
    console.log('layout', x, y, JSON.stringify(fits))
    assert(fits.every((v) => v.ok))
  }
  await click('#settings .back')
  await click('#snooker')
  await stage('hand')
  await click('#ready')
  await stage('aim')
  await view('snook')
  await key('v')
  await view('snooktop')
  await w.keyboard.down('Space')
  await wait(616)
  await w.keyboard.up('Space')
  await stage('roll')
  await wait(1200)
  await view('snookbreak')
  await key('Escape')
  await click('#settings .back')
  await stage('menu')
  const check = await w.evaluate(() => document.getElementById('loading').hidden)
  assert(check)
  assert.deepEqual(errors, [])
  console.log('All UI checks passed')
  await click('#gear')
  await w
    .locator('#quit')
    .click({ timeout: 2000 })
    .catch(() => {})
} finally {
  await app.close().catch(() => {})
}
