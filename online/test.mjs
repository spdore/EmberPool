import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
const local = !process.argv[2],
  url = process.argv[2] || 'http://127.0.0.1:18893'
const proc = local
  ? spawn(process.execPath, ['server.cjs'], {
      cwd: import.meta.dirname + '/dist',
      env: { ...process.env, PORT: 18893 },
      stdio: 'inherit',
    })
  : null
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--enable-unsafe-swiftshader',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
  ],
})
const context = await browser.newContext({ viewport: { width: 1100, height: 690 } })
const errors = []
async function open() {
  const page = await context.newPage()
  if (process.env.TEST_LOCAL_ASSETS)
    await page.route('**/assets/*', (route) =>
      route.fulfill({
        path:
          import.meta.dirname +
          '/dist/public/assets/' +
          new URL(route.request().url()).pathname.split('/').pop(),
      }),
    )
  await page.addInitScript(() => {
    const Native = window.Audio
    window.Audio = class extends Native {
      constructor() {
        super()
        window.testMusic = this
      }
    }
    window.rates = []
    window.scheduledNotes = 0
    const original = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (...args) {
      window.scheduledNotes++
      return original.apply(this, args)
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.rates.push(this.buffer?.sampleRate)
      return start.apply(this, args)
    }
  })
  page.on('requestfailed', (r) => console.log(r.url(), r.failure()?.errorText))
  page.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 200))
  })
  await page.goto(url, { timeout: 300000 })
  await page.waitForSelector('#solo', { timeout: 300000 })
  return page
}
const wait = (p, s) => p.waitForSelector('body[data-stage="' + s + '"]', { timeout: 40000 })
try {
  const [a, b] = [await open(), await open()]
  console.log('loaded')
  assert.equal(await a.evaluate(() => performance.getEntriesByType('resource').some(e=>/impacts\.bin|\.mp3/.test(e.name))),false)
  await a.waitForTimeout(700)
  await a.screenshot({ path: 'online/menu.jpg' })
  for (const factor of [1, 1.25, 1.5, 2]) {
    await a.evaluate((z) => (document.querySelector('#home').style.zoom = z), factor)
    const style = await a.locator('#solo').evaluate((el) => getComputedStyle(el).backgroundImage)
    assert.ok(style.includes('image/svg+xml'))
  }
  await a.evaluate(() => (document.querySelector('#home').style.zoom = ''))
  assert.equal(await a.locator('#loadStatus progress').evaluate((e) => e.value), 1)
  await a.click('#solo')
  await a.click('#eight')
  await wait(a, 'aim')
  await a.waitForFunction(() => performance.getEntriesByType('resource').some(e=>e.name.includes('impacts.bin') && e.decodedBodySize>0))
  for (const width of [800, 960, 1100, 1280, 1920]) {
    await a.setViewportSize({ width, height: Math.round((width * 9) / 16) })
    const [offset, gap] = await a.evaluate(() => {
      const dial = document.querySelector('#precision').getBoundingClientRect()
      return [
        dial.x + dial.width / 2 - innerWidth / 2,
        document.querySelector('#powerbar').getBoundingClientRect().left - dial.right,
      ]
    })
    console.log(width, offset, gap)
    assert.ok(Math.abs(offset) < 1 && gap >= 0)
  }
  await a.setViewportSize({ width: 1100, height: 690 })
  await a.keyboard.press('v')
  await a.keyboard.type('555555555')
  await a.waitForTimeout(800)
  await a.screenshot({ path: 'online/paths.jpg' })
  await a.keyboard.type('555555555')
  await a.click('#fire')
  await wait(a, 'roll')
  assert.ok(await a.evaluate(() => window.rates.includes(48000)))
  console.log('AI break')
  await a.click('#gear')
  await a.waitForFunction(() => window.scheduledNotes > 0)
  assert.equal(await a.locator('#song option').count(), 27)
  assert.ok(await a.evaluate(() => !window.testMusic.hasAttribute('src')))
  await a.waitForTimeout(450)
  await a.screenshot({ path: 'online/mixer.jpg' })
  assert.equal(await a.locator('#jazz a').count(), 0)
  await a.click('#creditsOpen')
  await a.click('#credits button')
  await a.click('#prevSong')
  assert.equal(await a.locator('#song').inputValue(),'23')
  await a.click('#nextSong')
  assert.equal(await a.locator('#song').inputValue(),'0')
  await a.click('#muteMusic')
  const notes = await a.evaluate(() => window.scheduledNotes)
  await a.waitForTimeout(450)
  assert.equal(await a.evaluate(() => window.scheduledNotes), notes)
  await a.click('#muteMusic')
  await a.waitForFunction(n => window.scheduledNotes > n, notes)
  await a.selectOption('#song','24')
  await a.waitForFunction(() => window.testMusic.currentTime > 0)
  await a.click('#muteMusic')
  assert.ok(await a.evaluate(() => window.testMusic.paused))
  await a.click('#muteMusic')
  for (const song of ['docks', 'brunch', 'george']) {
    await a.click('#nextSong')
    await a.waitForFunction(
      (n) => window.testMusic.currentSrc.endsWith(n + '.mp3') && window.testMusic.currentTime > 0,
      song,
    )
  }
  await a.selectOption('#song','2')
  assert.ok(await a.evaluate(() => window.testMusic.paused))
  console.log('24 synthesized tracks, recording selection, cycling & mute passed')
  await a.click('#settings .back')
  await a.click('#stay')
  assert.equal(await a.locator('#settings').isVisible(), true)
  await a.click('#settings .back')
  await a.click('#confirmLeave')
  await a.click('#solo')
  await a.click('#snooker')
  await wait(a, 'hand')
  await a.click('#ready')
  await wait(a, 'aim')
  await a.click('#gear')
  await a.click('#settings .back')
  await a.click('#confirmLeave')
  await a.click('#duo')
  await a.click('#create')
  await a.click('#eight')
  await a.waitForSelector('#code')
  const code = (await a.innerText('#code')).slice(-6)
  await b.click('#duo')
  await b.fill('#join input', code)
  await b.click('#join button')
  await wait(a, 'aim')
  await wait(b, 'wait')
  assert.equal(await a.getAttribute('#chalk', 'data-left'), '3')
  await a.click('#chalk')
  await a.waitForTimeout(1550)
  await a.keyboard.press('c')
  assert.equal(await a.getAttribute('#chalk', 'data-left'), '2')
  await a.reload({ timeout: 300000 })
  await wait(a, 'aim')
  assert.equal(await a.getAttribute('#chalk', 'data-left'), '2')
  await a.waitForTimeout(400)
  await a.screenshot({ path: 'online/room.jpg' })
  console.log('paired')
  await a.locator('#power').evaluate((el) => {
    el.value = 4
    el.dispatchEvent(new Event('input'))
  })
  await a.click('#fire')
  await wait(b, 'hand')
  await b.click('#ready')
  await wait(b, 'aim')
  assert.equal(await b.getAttribute('#chalk', 'data-left'), '3')
  console.log('handoff')
  await b.reload({ timeout: 300000 })
  await wait(b, 'hand')
  await b.click('#ready')
  await b.click('#fire')
  await wait(a, 'roll')
  console.log('resume & shot')
  await b.click('#leave')
  await b.keyboard.press('Escape')
  await b.waitForSelector('#exitCheck', { state: 'hidden' })
  assert.equal(await b.isVisible('#room'), true)
  await b.click('#leave')
  await b.click('#confirmLeave')
  await a.waitForSelector('#solo')
  await a.click('#duo')
  const shots = []
  a.on('websocket', (socket) =>
    socket.on('framesent', (frame) => shots.push(JSON.parse(frame.payload))),
  )
  await a.click('#create')
  await a.click('#snooker')
  await a.waitForSelector('#code')
  assert.match(await a.innerText('#room'), /斯诺克/)
  const snCode = (await a.innerText('#code')).slice(-6)
  await b.click('#duo')
  await b.fill('#join input', snCode)
  await b.click('#join button')
  await wait(a, 'hand')
  await wait(b, 'wait')
  await a.waitForTimeout(500)
  await a.screenshot({ path: 'online/snooker.jpg' })

  await a.mouse.click(260, 370)
  await a.mouse.click(550, 348)
  await a.click('#ready')
  await wait(a, 'aim')
  await a.click('#fire')
  await wait(b, 'roll')
  await b.waitForTimeout(850)
  await b.screenshot({ path: 'online/overview.jpg' })
  const shot = shots.find((s) => s.type === 'shoot')
  assert.ok(shot.cx > 0 && shot.cz > 1.15 && shot.cz < 1.31)
  await a.click('#leave')
  await a.click('#confirmLeave')
  await a.waitForSelector('#solo')
  assert.equal(errors.length, 0)
  console.log('pass')
} finally {
  await browser.close()
  proc?.kill()
}
