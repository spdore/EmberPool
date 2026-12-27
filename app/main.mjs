import { setupMusic } from './music.mjs'
import { loadImpacts } from './impact-bank.mjs'
import { cards,available } from './skills.mjs'
import { lobby } from './rooms.mjs'
import { Game, dt, clamp, angle } from './game.mjs'
import { dragAngle, tapAngle, holdAngle, zoomMap, panMap, resetLens, wheelScale, lowLens, shotLens, zoomLimits } from './aim.mjs'
import { planShot, options, trace } from './ai.mjs'
import { render, init, world, rebuild, pickAim, submitted, viewport, canRender, frameMeter } from './scene.mjs'
const $ = (sel) => document.querySelector(sel),
  all = (sel) => [...document.querySelectorAll(sel)]
const { PI, sin, cos, abs, min, max, hypot } = Math
let g,
  s,
  drag,
  clock = performance.now(),
  acc = 0,
  keys = new Set(),
  noticeUntil = 0,
  ac,
  volume,
  fx,
  voices = 0
const panel = $('#settings'),
  meter = $('#fps'),
  ruler = $('#vernier i'),
  power = $('#power'),
  elev = $('#elevation'),
  spin = $('#spin'),
  canvas = $('canvas')
let meterStart = 0,
  frameCount = 0
function countFrame() {
  const now = performance.now()
  if (!meterStart) {
    meterStart = now
    frameCount = 0
    return
  }
  frameCount++
  if (now - meterStart < 600) return
  meter.textContent = String(Math.round((1000 * frameCount) / (now - meterStart)))
  meterStart = now
  frameCount = 0
}
document.addEventListener('visibilitychange', () => {
  meterStart = 0
  if(document.hidden)frameMeter()?.stop()
  clock = performance.now()
})
let music,
  shotClock = 0
const variants = {
  cue: ['cue', 'cue2'],
  hit: ['hit', 'hit2', 'hit3'],
  hitSoft: ['hitSoft', 'hitSoft2'],
  rail: ['rail', 'rail2'],
}
const take = {}
function audio() {
  if (ac) {
    ac.resume()
    return
  }
  ac = new AudioContext()
  volume = ac.createGain()
  volume.gain.value = +$('#volume').value / 100
  let comp = ac.createDynamicsCompressor()
  volume.connect(comp).connect(ac.destination)
  music.attach(ac)
  let rev = ac.createConvolver(),
    ir = ac.createBuffer(2, ac.sampleRate * 0.5, ac.sampleRate)
  for (let k = 0; k < 2; k++) {
    let d = ir.getChannelData(k)
    for (let j = 0; j < d.length; j++)
      d[j] = (Math.random() * 2 - 1) * Math.exp((-8 * j) / d.length)
  }
  rev.buffer = ir
  let wet = ac.createGain()
  wet.gain.value = 0.17
  rev.connect(wet).connect(volume)
  fx = { rev }
  if (typeof IMPACTS !== 'undefined') {
    // Never stall the first frame or first input on the optional sample bank.
    // Synthesis below also covers offline use and slow connections.
    loadImpacts(IMPACTS,ac).then(samples=>{
      Object.assign(fx,samples)
      wet.gain.setTargetAtTime(.018,ac.currentTime,.025)
    }).catch(()=>{})
  }
  for (let [key, fs, dur, noise] of [
    ['hit', [900, 1840, 3260, 4420], 0.085, 0.27],
    ['pot', [117, 308, 563], 0.26, 0.63],
    ['cue', [382, 854, 2178, 3155], 0.13, 0.58],
    ['rail', [176, 455, 773], 0.14, 0.23],
  ]) {
    let buf = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate),
      data = buf.getChannelData(0),
      prev = 0
    for (let j = 0; j < data.length; j++) {
      let t = j / ac.sampleRate,
        v = t / dur
      prev = (Math.random() - 0.5) * 0.62 + prev * 0.53
      data[j] =
        Math.exp(-v * 9) *
          fs.reduce((b, f, i) => b + sin(t * 2 * PI * f) * Math.exp(-i * v * 4) * 0.2, 0) +
        prev * noise * Math.exp(-v * 24)
      if (key === 'pot' && t > 0.066) data[j] += data[j - Math.floor(ac.sampleRate * 0.066)] * 0.49
    }
    fx[key] = buf
  }
}
let clusterStart = -1, clusterCount = 0
function sound(type, v, x,skill) {
  if (!ac || v < 0.06 || voices > 11) return
  if(type==='skill'){
    const a=ac.createOscillator(),gain=ac.createGain(),now=ac.currentTime
    a.frequency.value=[0,105,780,410,275][skill]
    a.frequency.exponentialRampToValueAtTime([0,48,1040,820,132][skill],now+.26)
    gain.gain.setValueAtTime(.094,now)
    gain.gain.exponentialRampToValueAtTime(.0001,now+.4)
    a.connect(gain).connect(volume)
    a.start(now)
    a.stop(now+.41)
    return
  }
  // A packed rack can produce dozens of contacts within a single 360 Hz tick.
  let layer = 0
  if (type === 'cue') clusterStart = -1
  if (type === 'hit' && g?.shot) {
    if (g.shot.time - clusterStart > 0.016) {
      clusterStart = g.shot.time
      clusterCount = 0
    }
    if (clusterCount >= 3) return
    layer = clusterCount++
  }
  voices++
  let src = ac.createBufferSource(),
    pan = ac.createStereoPanner(),
    gain = ac.createGain()
  const key = v < (type === 'cue' ? 1 : 1.18) && fx[type + 'Soft'] ? type + 'Soft' : type
  const choices = variants[key]
  if (choices && fx[choices[1]]) {
    take[key] = ((take[key] ?? -1) + 1) % choices.length
    src.buffer = fx[choices[take[key]]]
  } else src.buffer = fx[key]
  src.playbackRate.value = 0.986 + Math.random() * 0.028
  pan.pan.value = clamp(x, -1, 1) * 0.65
  gain.gain.value = min(1.05, v ** 0.65 * 0.56 + (type === 'pot' ? 0.5 : 0))
  gain.gain.value *= type === 'rail' ? 0.48 : [1, 0.57, 0.32][layer]
  src.connect(gain).connect(pan)
  pan.connect(volume)
  pan.connect(fx.rev)
  const now = ac.currentTime
  if (type === 'cue') {
    shotClock = now
    music?.duck()
  }
  if (g?.shot && type !== 'cue') {
    // Retain sub-frame impact spacing, but resync after pauses or slow frames.
    const elapsed = g.shot.time
    if (Math.abs(now - shotClock - elapsed) > 0.08) shotClock = now - elapsed
    src.start(Math.max(now, shotClock + elapsed + 0.012) + layer * 0.005)
  } else src.start()
}
function fill(el) {
  el.style.setProperty('--fill', (100 * (el.value - el.min)) / (el.max - el.min) + '%')
}
$('#volume').value = localStorage.vol ?? 65
$('#guide').checked = localStorage.guide !== 'false'
const shotView = $('#shotView')
const views = ['pull', 'stay', 'wide']
shotView.value = views.includes(localStorage.shotView) ? localStorage.shotView : 'pull'
shotView.onchange = () => {
  localStorage.shotView = shotView.value
  if (s) shotLens(s,shotView.value)
}
$('#volume').oninput = (e) => {
  audio()
  localStorage.vol = e.target.value
  volume.gain.value = +e.target.value / 100
  fill(e.target)
}
$('#volume').onchange = () => sound('hit', 1.7, 0)
$('#guide').onchange = (e) => (localStorage.guide = s.guide = e.target.checked)
$('#full').onchange = (e) => window.desktop.full(e.target.checked)
window.desktop?.onFull((v) => ($('#full').checked = v))
$('#quit').onclick = () => window.desktop.quit()
fill($('#volume'))
music = setupMusic(audio, fill)
let arrowAge = 0
const fineMode = () => s.fine || keys.has('ShiftLeft') || keys.has('ShiftRight')
function showMode() {
  if (!s) return
  const fine = fineMode()
  $('#fine').setAttribute('aria-pressed', String(fine))
  $('#coarse').setAttribute('aria-pressed', String(!fine))
  $('#precision').classList.toggle('fine', fine)
}
function selectMode(fine) {
  if (s.phase !== 'aim' || panel.open) return
  s.fine = fine
  if (drag) drag.relative = true
  showMode()
}
$('#fine').onclick = () => selectMode(true)
$('#coarse').onclick = () => selectMode(false)
function rotateAim(rad) {
  s.aim += rad
  s.dial = (s.dial + (rad / dragAngle(1, fineMode())) * 0.68) % 48
  ruler.style.transform = 'translateX(' + s.dial + 'px)'
}
$('#vernier').onpointerdown = (e) => {
  if (panel.open || s.phase!=='aim' || e.button!==0) return
  e.preventDefault()
  $('#vernier').setPointerCapture(e.pointerId)
  drag = { x: e.clientX, y: e.clientY, relative: true, move: 0 }
}
$('#vernier').onwheel = (e) => {
  e.preventDefault()
  if (!panel.open && s.phase === 'aim') rotateAim(tapAngle(-Math.sign(e.deltaY), fineMode()))
}
function displayChalk() {
  $('#chalk').style.setProperty('--coating', g.chalk * 360 + 'deg')
  $('#chalk').classList.toggle('dry', g.chalk < 0.3)
  const left = g.uses[g.turn]
  const button = $('#chalk')
  button.dataset.left = left
  button.disabled = left === 0 || g.chalk === 1
  button.title =
    (left === 0 ? '巧粉已用完' : g.chalk === 1 ? '已擦满' : '擦巧粉 · C') +
    ' · 剩余 ' +
    left +
    ' 次 · 杆头 ' +
    Math.round(g.chalk * 10000) / 100 +
    '%'
  button.setAttribute('aria-label', button.title)
}
function chalk() {
  if (panel.open || s.phase !== 'aim' || s.time - s.chalkAt < 1.18 || s.charge) return
  if (!g.applyChalk()) return
  net?.send({ type: 'chalk' })
  audio()
  s.chalkAt = s.time
  displayChalk()
  $('#chalk').animate([{ scale: 1 }, { scale: 1.16, filter: 'brightness(1.7)' }, { scale: 1 }], {
    duration: 670,
  })
  if (fx.chalk) {
    const rub = ac.createBufferSource()
    rub.buffer = fx.chalk
    rub.connect(volume)
    rub.start(ac.currentTime + 0.08)
    return
  }
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.88), ac.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  for (let i = 0; i < data.length; i++) {
    const p = i / data.length,
      x = Math.random() - 0.5
    data[i] = (x - last) * 0.092 * Math.sin(p * 3 * PI) ** 4 * Math.sin(p * PI)
    last = x
  }
  const src = ac.createBufferSource()
  src.buffer = buffer
  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 3250
  filter.Q.value = 0.75
  src.connect(filter).connect(volume)
  src.start(ac.currentTime + 0.12)
}
$('#chalk').onclick = chalk
function resetInput() {
  keys.clear()
  drag = null
  if (s) {
    s.charge = false
    s.pull = 0.017
    showMode()
  }
}
function clickSound(soft = false) {
  if (!ac || ac.state !== 'running' || typeof IMPACTS !== 'undefined') return
  const src = ac.createBufferSource(),
    gain = ac.createGain()
  src.buffer = fx[soft ? 'rail' : 'cue']
  src.playbackRate.value = soft ? 2.04 : 1.54
  gain.gain.value = soft ? 0.12 : 0.26
  src.connect(gain).connect(volume)
  src.start()
}
for (let el of all('button,summary')) {
  el.addEventListener('pointerenter', () => clickSound(true))
  el.addEventListener('click', () => {
    if (el.id !== 'fire') clickSound()
  })
}
function pause() {
  if (!s) return
  resetInput()
  if (panel.open) panel.close()
  else {
    panel.querySelector('.close').textContent = s.phase === 'menu' ? '返回球房' : '继续游戏'
    panel.querySelector('.close').hidden = s.phase === 'menu'
    panel.querySelector('.back').hidden = s.phase === 'menu'
    if (!window.desktop && s.phase === 'menu') {
      panel.querySelector('.close').hidden = false
      panel.querySelector('.close').textContent = '返回球房'
    }
    panel.showModal()
    panel.querySelector('.close:not([hidden]),input').focus()
  }
}
panel.oncancel = (e) => {
  e.preventDefault()
  pause()
}
$('#gear').onclick = $('.close').onclick = pause
function controls() {
  power.value = Math.round(s.power * 100)
  $('#percent').textContent = power.value + '%'
  elev.value = Math.round((s.elev * 180) / PI)
  $('#lift output').textContent = elev.value + '°'
  $('#stick').setAttribute('transform', 'rotate(' + elev.value + ' 35 24)')
  $('#spin em').style.left = 50 + s.side * 25.5 + '%'
  $('#spin em').style.top = 50 - s.high * 25.5 + '%'
  fill(power)
  fill(elev)
  $('#powerbar').style.setProperty('--charge', power.value + '%')
  $('#lift').style.setProperty('--degree', elev.value + 'deg')
}
function choose(id) {
  if(!g.arcade || s.phase!=='aim' || s.charge || panel.open)return
  if(available(g,id))s.skill=s.skill===id?0:id
  updateSkills()
}
for(let i=1;i<cards.length;i++){
  const button=document.createElement('button')
  button.style.setProperty('--ink',cards[i].color)
  button.title=cards[i].tip+' · 消耗 '+cards[i].cost+' · 冷却 '+cards[i].rest+' 杆'
  button.onclick=()=>choose(i)
  $('#cards').append(button)
}
function updateSkills(){
  const hide=!g.arcade || ['end','menu','hand'].includes(s.phase)
  $('#skills').hidden=hide
  if(hide)return
  const me=g.turn===(s.seat??0),turn=g.turn
  const id=s.skill||0
  $('#energy').textContent=(me?'你':'对手')+'  '+ '◆'.repeat(g.energy[turn])+'◇'.repeat(5-g.energy[turn])
  for(const [j,el] of all('#cards button').entries()){
    const i=j+1,rest=g.cool[turn][i]
    el.setAttribute('aria-pressed',String(id===i))
    el.disabled=s.phase!=='aim'||!available(g,i)
    el.innerHTML='<kbd>'+i+'</kbd>'+cards[i].name+'<small>'+(rest?'余'+rest+'杆':'◆'+cards[i].cost)+'</small>'
  }
  $('#skillInfo').textContent=id?cards[id].tip:s.phase==='aim'?'按 1–4 选绝技，再按取消 · 合法击球恢复一格':''
}
function stage(name) {
  s.phase = name
  updateSkills()
  s.age = 0
  document.body.dataset.stage = name
  const menu = name === 'menu'
  $('#home').hidden = !menu
  $('#hud').hidden = menu
  $('#play').hidden = name !== 'aim'
  $('#finish').hidden = name !== 'end'
  $('#hand').hidden = name !== 'hand'
  if (name === 'hand')
    $('#hand').firstChild.textContent =
      g.hand === 'D' ? '在金色 D 区内点击或拖动母球 ' : '点击台面摆放母球 '
  $('.back').hidden = false
  $('#settings .back').hidden = menu
  $('#cam').hidden = name === 'hand'
  if(name==='hand') {
    // A previously magnified map can leave the placement zone off screen.
    s.mapX = s.mapZ = 0
    s.mapZoom = 1
  }
  if(name==='strike' && g.turn===(s.seat??0)) shotLens(s,shotView.value)
  if (name === 'end') {
    $('#finish h2').textContent =
      g.win === (net?.seat ?? 0) ? '你赢了' : net?.active ? '对方获胜' : '电脑获胜'
    if(net){
      $('#switch').textContent = g.t.sn ? '切换中式八球' : '切换斯诺克'
      $('#thirdMode').textContent=g.arcade?'切换中式八球':'切换绝技八球'
    }
    $('#finish p').textContent = g.score.join('  ∶  ')
  }
  for (let i = 0; i < 2; i++) {
    let el = $(i ? '#cpu' : '#human')
    el.classList.toggle('active', g.turn === i)
    let counter = el.querySelector('b')
    if (counter.dataset.score !== String(g.score[i])) {
      counter.dataset.score = g.score[i]
      counter.replaceChildren(
        ...String(g.score[i])
          .padStart(3, '0')
          .split('')
          .map((n, j) => {
            let digit = document.createElement('u')
            digit.textContent = n
            if (j < 3 - String(g.score[i]).length) digit.className = 'dim'
            return digit
          }),
      )
    }
    let mark = el.querySelector('i')
    mark.removeAttribute('class')
    if (g.groups[i] !== null) mark.className = g.groups[i] ? 'stripe' : 'solid'
  }
  let t = $('#target')
  t.replaceChildren()
  if (!menu && !g.t.sn && g.on() === 2) t.innerHTML = '<i class="eight">8</i>'
  if (g.t.sn) {
    let c = [
      'conic-gradient(#e04033,#fdc631,#28a25c,#409ae4,#ec87ab,#e04033)',
      '#db171a',
      '#fcd023',
      '#139457',
      '#95522d',
      '#2479ce',
      '#ed869d',
      '#08090a',
    ]
    if (c[g.target]) {
      let i = document.createElement('i')
      i.className = 'orb'
      i.style.background = c[g.target]
      t.append(i)
    }
  }
  controls()
}
let opponent,
  nextPlan = 0,
  planTimer
function cancelPlan() {
  nextPlan++
  clearTimeout(planTimer)
  if (opponent) opponent.onmessage = opponent.onerror = opponent.onmessageerror = null
}
function think() {
  const id = ++nextPlan
  s.waiting = true
  stage('cpu')
  const position = g.fork()
  function accept({ a, p, x, z,skill=0 }) {
    if (id !== nextPlan || s.phase !== 'cpu') return
    cancelPlan()
    if (g.hand) Object.assign(g.cue, { x, z })
    s.aim = a
    s.power = p
    s.age = 0
    s.waiting = false
    s.skill=skill
    updateSkills()
  }
  function localTurn() {
    if (id !== nextPlan) return
    opponent?.terminate()
    opponent = null
    accept(planShot(position))
  }
  try {
    opponent ??= new Worker('opponent.js')
    opponent.onmessage = ({ data }) => {
      if (data.id === id) accept(data.shot)
    }
    opponent.onerror = opponent.onmessageerror = localTurn
    planTimer = setTimeout(localTurn, 5000)
    opponent.postMessage({ id, position })
  } catch {
    localTurn()
  }
}
function start(mode) {
  $('#human strong').textContent = '玩家'
  $('#cpu strong').textContent = '电脑'
  fives = 0
  cancelPlan()
  meterStart = 0
  resetInput()
  panel.close()
  $('#toast').hidden = true
  g = new Game(mode === 'sn',mode==='skill')
  g.sound = sound
  s = {
    aim: 0,
    skill: 0,
    fine: false,
    dial: 0,
    chalkAt: -10,

    snap: true,
    top: false,
    time: 0,
    power: 0.92,
    elev: 0,
    side: 0,
    high: 0,
    pull: 0.018,
    guide: $('#guide').checked,
    lockAim: localStorage.lockAim==='true',
  }
  resetLens(s)
  $('#cam').classList.remove('active')
  rebuild(g)
  if (mode === 'menu') {
    stage('menu')
    return
  }
  audio()
  if (g.hand) stage('hand')
  else aim()
}
function aim() {
  s.skill=0
  // Face a playable object ball. The player chooses the cut and power.
  let a = options(g)[0]?.a ?? 0
  let hit = trace(g, a).hit
  if (!g.breaking && hit) {
    let direct = angle(hit.x - g.cue.x, hit.z - g.cue.z)
    if (trace(g, direct).hit === hit) a = direct
  }
  s.aim = a
  s.anchorYaw=a
  s.orbit = 0
  s.power = g.breaking ? (g.t.sn ? 0.47 : 0.94) : 0.44
  s.dial = 0
  ruler.style.transform = ''
  showMode()
  displayChalk()
  stage('aim')
}
function settle() {
  if (net?.active) return stage('wait')
  const { notice } = g.settle()
  s.skill=0
  if (notice) clickSound()
  if (notice && g.win === null) {
    $('#toast').hidden = false
    $('#toast').textContent = notice
    noticeUntil = s.time + 1.9
  }
  s.elev = s.side = s.high = s.orbit = 0
  s.pull = 0.017
  if (g.win !== null) stage('end')
  else if (g.turn) think()
  else if (g.hand) stage('hand')
  else aim()
}
function fire() {
  if (panel.open || !['aim', 'cpu'].includes(s.phase)) return
  audio()
  if (net?.active) {
    net.send({
      type: 'shoot',
      a: s.aim,
      p: s.power,
      x: s.side,
      y: s.high,
      e: s.elev,
      skill:s.skill,
      cx: g.cue.x,
      cz: g.cue.z,
    })
    resetInput()
    return stage('wait')
  }
  s.charge = false
  drag = null
  stage('strike')
}
function view() {
  if (!s || s.phase === 'menu' || s.phase === 'hand') return
  s.top = !s.top
  s.anchorYaw=s.aim
  drag = null
  $('#cam').classList.toggle('active', s.top)
  $('#cam').setAttribute('aria-pressed',String(s.top))
  s.snap = true
}
function resetCamera() {
  if(!s || panel.open)return
  drag=null
  resetLens(s)
  if(s.phase==='roll' || s.phase==='cpu' || s.phase==='wait'){
    s.holdView=false
    s.watchYaw=shotView.value==='wide'?-PI/2:0
  }
  s.snap=true
}
$('#resetCam').onclick=resetCamera
$('#cam').onclick = view
$('#eight').onclick = () => start('eight')
$('#skill').onclick = () => start('skill')
$('#snooker').onclick = () => start('sn')
$('#again').onclick = () => start(g.t.sn ? 'sn' : g.arcade?'skill':'eight')
all('.back').forEach((el) => (el.onclick = () => (s.phase === 'menu' ? pause() : start('menu'))))
$('#fire').onclick = fire
const net = window.desktop
  ? null
  : lobby({
      start,
      receive,
      freeze: () => {
        resetInput()
        stage('wait')
      },
    })
if (net) {
  $('#again').onclick = () => net.replay(g.t.sn,g.arcade)
  $('#switch').onclick = () => net.replay(!g.t.sn)
  $('#thirdMode').onclick = () => net.replay(false,!g.arcade)
  all('.back').forEach(
    (el) => (el.onclick = () => (s.phase === 'menu' ? pause() : net.confirmExit())),
  )
}
function receive(m, seat) {
  resetInput()
  if (m.type === 'shot') {
    Object.assign(g.cue, { x: m.cx, z: m.cz })
    g.chalk = m.chalk
    Object.assign(s, { aim: m.a, power: m.p, side: m.x, high: m.y, elev: m.e,skill:m.skill||0 })
    stage('strike')
    return
  }
  const { b, ...rest } = m.game
  if (s.phase === 'menu' || g.t.sn !== rest.t.sn || g.arcade!==rest.arcade || (g.win !== null && rest.win === null))
    start(rest.t.sn ? 'sn' : rest.arcade?'skill':'eight')
  // Preserve local orientations and input while applying the authoritative position.
  Object.assign(g, rest)
  b.forEach((ball, i) => Object.assign(g.b[i], ball))
  Object.assign(s, { seat, elev: 0, side: 0, high: 0, orbit: 0, snap: true,skill:0 })
  $('#human strong').textContent = seat === 0 ? '你' : '对方'
  $('#cpu strong').textContent = seat === 1 ? '你' : '对方'
  if (m.notice && g.win === null && !m.status) {
    $('#toast').hidden = false
    $('#toast').textContent = m.notice
    noticeUntil = s.time + 2
  }
  if (m.status) stage('wait')
  else if (g.win !== null) stage('end')
  else if (g.turn !== seat) stage('wait')
  else if (g.hand) stage('hand')
  else aim()
}
$('#ready').onclick = () => {
  if(!s || s.phase!=='hand' || panel.open)return
  g.hand = ''
  aim()
}
power.oninput = () => {
  s.power = +power.value / 100
  controls()
}
function setAngle(e) {
  let r = $('#lift').getBoundingClientRect()
  elev.value = clamp(
    (Math.atan2(r.top + r.height * 0.9 - e.clientY, r.left + r.width * 0.763 - e.clientX) * 180) /
      PI,
    0,
    76,
  )
  elev.oninput()
}
$('#lift').onpointerdown = (e) => {
  e.preventDefault()
  $('#lift').setPointerCapture(e.pointerId)
  drag = { angle: true }
  setAngle(e)
}
elev.oninput = () => {
  s.elev = (+elev.value * PI) / 180
  controls()
}
function tip(x, y) {
  let d = max(1, hypot(x, y))
  s.side = x / d
  s.high = y / d
  controls()
}
function spinAt(e) {
  let r = spin.getBoundingClientRect()
  tip(
    ((e.clientX - r.left) / r.width - 0.5) / 0.255,
    (0.5 - (e.clientY - r.top) / r.height) / 0.255,
  )
}
spin.onpointerdown = (e) => {
  drag = { spin: true }
  spin.setPointerCapture(e.pointerId)
  spinAt(e)
}
spin.ondblclick = () => tip(0, 0)
document.oncontextmenu = (e) => e.preventDefault()
function overhead() {
  return s.top || s.phase === 'hand'
}
canvas.onpointerdown = (e) => {
  if (!s || panel.open || drag || ![0, 2].includes(e.button) || s.phase === 'menu') return
  const right = e.button === 2
  if (s.phase !== 'aim' && s.phase !== 'hand' && !right) return
  document.activeElement?.blur()
  canvas.setPointerCapture(e.pointerId)
  drag = {
    pointer: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    move: 0,
    right,
    relative: fineMode() || e.shiftKey,
    phase: s.phase,
    top: overhead(),
    aimPoint: !right && s.phase === 'aim' ? pickAim(g, e.clientX, e.clientY) : null,
  }
  if (!right && s.phase === 'hand') place(e)
}
function place(e) {
  let p = world(e.clientX, e.clientY)
  if (p && g.valid(p.x, p.z)) Object.assign(g.cue, { x: p.x, z: p.z })
}
window.onpointermove = (e) => {
  if (!drag || (drag.pointer !== undefined && drag.pointer !== e.pointerId)) return
  if (drag.angle) {
    setAngle(e)
    return
  }
  if (drag.spin) {
    spinAt(e)
    return
  }
  let x = e.clientX,
    y = e.clientY,
    dx = x - drag.x,
    dy = y - drag.y
  if (drag.pointer !== undefined && (drag.phase !== s.phase || drag.top !== overhead())) {
    drag = null
    return
  }
  if (drag.right && overhead()) {
    panMap(s, g.t, dx / viewport.width, dy / viewport.height, viewport.width / viewport.height)
    drag.x = x
    drag.y = y
    return
  }
  if (s.phase === 'hand') {
    if (!drag.right) place(e)
    return
  }
  if (drag.right && s.phase !== 'aim') {
    s.holdView=false
    s.watchYaw+=dx*.004
    s.watchPitch=clamp(s.watchPitch+dy*.0028,.31,1.47)
    drag.x=x
    drag.y=y
    return
  }
  if (s.phase !== 'aim') return
  if (!drag.move && !drag.relative && !drag.right && hypot(dx, dy) < 3) return
  drag.x = x
  drag.y = y
  drag.move += abs(dx) + abs(dy)
  if (drag.right) {
    s.beforeLow=null
    s.orbit += dx * 0.004
    s.pitch = clamp(s.pitch + dy * 0.0028, 0.084, 1.47)
  } else if (s.top && !drag.relative && !fineMode() && !e.shiftKey) {
    let p = world(x, y, g.t.r)
    if (p && hypot(p.x - g.cue.x, p.z - g.cue.z) > 0.001)
      s.aim = angle(p.x - g.cue.x, p.z - g.cue.z)
  } else {
    drag.relative = true
    rotateAim(dragAngle(dx, fineMode() || e.shiftKey))
  }
}
window.onpointerup = (e) => {
  if (drag?.pointer !== undefined && drag.pointer !== e.pointerId) return
  if (
    drag?.pointer === e.pointerId &&
    !drag.right &&
    !drag.move &&
    drag.phase === 'aim' &&
    s.phase === 'aim' &&
    !panel.open &&
    !s.charge &&
    drag.top === overhead() &&
    drag.aimPoint &&
    hypot(e.clientX - drag.x, e.clientY - drag.y) < 3
  ) {
    const p = drag.aimPoint
    const next = angle(p.x - g.cue.x, p.z - g.cue.z)
    if (cos(next - s.aim - s.orbit) < 0.48) s.snap = true
    s.aim = next
    s.anchorYaw=next
    s.orbit = 0
    s.dial = 0
    ruler.style.transform = ''
  }
  drag = null
}
window.onpointercancel = resetInput
canvas.addEventListener(
  'wheel',
  (e) => {
    if (!s || panel.open || s.phase === 'menu' || !e.deltaY) return
    e.preventDefault()
    const scale = wheelScale(e.deltaY, e.deltaMode)
    if (drag) drag.aimPoint = null
    if (overhead())
      zoomMap(
        s,
        g.t,
        scale,
        e.clientX / viewport.width,
        e.clientY / viewport.height,
        viewport.width / viewport.height,
      )
    else if (g.turn !== (s.seat ?? 0) || ['roll', 'end', 'wait'].includes(s.phase))
      s.overviewZoom = clamp(s.overviewZoom * scale, zoomLimits.overview, 3.2)
    else {
      s.beforeLow=null
      s.zoom = clamp(s.zoom / scale, zoomLimits.near, zoomLimits.far)
    }
  },
  { passive: false },
)
window.onblur = resetInput
let fives = 0
window.onkeydown = (e) => {
  if (!s || panel.open || net?.confirming) return
  let c = e.code
  // The room lobby handles its own shortcuts. Keep the meter available there
  // without capturing typing, IME composition or the browser print shortcut.
  if (c === 'KeyP' || c === 'F3') {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing ||
        e.target.isContentEditable || e.target.matches?.('input:not([type=range]):not([type=checkbox]), textarea, select')) return
    e.preventDefault()
    if (!e.repeat) {
      meter.hidden = !meter.hidden
      meter.textContent = '–'
      delete meter.dataset.rate
      if(meter.hidden)frameMeter()?.stop()
      meterStart = 0
      fives = 0
    }
    return
  }
  if (net && s.phase === 'menu') {
    if (c === 'Escape' && !e.repeat) pause()
    return
  }
  if (!net?.active && !e.repeat) {
    fives = ['Digit5', 'Numpad5'].includes(c) ? fives + 1 : 0
    if (fives === 9) {
      s.paths = !s.paths
      fives = 0
    }
  }
  if (s.phase === 'menu' && c === 'Enter' && document.activeElement === document.body) {
    e.preventDefault()
    start('eight')
    return
  }
  if (s.phase === 'menu' && ['ArrowDown', 'ArrowUp', 'KeyW', 'KeyS'].includes(c)) {
    e.preventDefault()
    const modes=all('#home .choice button')
    const i=modes.indexOf(document.activeElement)
    modes[i<0?0:(i+(['ArrowUp','KeyW'].includes(c)?2:1))%3].focus()
    return
  }
  if (c === 'Escape') {
    e.preventDefault()
    if (!e.repeat) pause()
    return
  }
  if (c === 'KeyV' && !e.repeat) view()
  if (c === 'KeyR' && !e.repeat) resetCamera()
  if (c === 'KeyB' && !e.repeat && s.phase!=='menu') {
    shotView.value=views[(views.indexOf(shotView.value)+1)%views.length]
    shotView.onchange()
    $('#toast').textContent='出杆镜头 · '+shotView.selectedOptions[0].textContent
    $('#toast').hidden=false
    noticeUntil=s.time+1.5
  }
  if (s.phase === 'hand' && c === 'Enter') {
    e.preventDefault()
    if(e.repeat)return
    $('#ready').click()
    return
  }
  if (s.phase !== 'aim') return
  if (['Space', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(c))
    e.preventDefault()
  if (e.repeat) return
  keys.add(c)
  if(/^(Digit|Numpad)[1-4]$/.test(c))choose(+c.at(-1))
  if (c === 'KeyF') selectMode(!s.fine)
  if (c === 'KeyL' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    s.lockAim=!s.lockAim
    localStorage.lockAim=s.lockAim
    s.anchorYaw=s.aim
    $('#toast').textContent=s.lockAim?'瞄准机位已锁定 · 右键仍可环视':'镜头跟随瞄准方向'
    $('#toast').hidden=false
    noticeUntil=s.time+1.5
  }
  if (c === 'KeyC') chalk()
  if (c === 'KeyG' && !net?.active) {
    s.paths=!s.paths
    $('#toast').textContent=s.paths?'练习轨迹已开启':'练习轨迹已关闭'
    $('#toast').hidden=false
    noticeUntil=s.time+1.5
  }
  if(c==='KeyH'){
    if(s.top)view()
    lowLens(s)
  }
  if (c === 'ShiftLeft' || c === 'ShiftRight') {
    if (drag) drag.relative = true
    showMode()
  }
  if (c === 'ArrowLeft' || c === 'ArrowRight') {
    rotateAim(tapAngle(c === 'ArrowRight' ? 1 : -1, fineMode()))
    arrowAge = 0
  }
  if (c === 'Space') {
    s.charge = true
    s.since = s.time
  }
  if (c === 'Enter') fire()
  if (c === 'KeyX') {
    s.elev = 0
    tip(0, 0)
  }
}
window.onkeyup = (e) => {
  keys.delete(e.code)
  if (e.code.startsWith('Shift')) showMode()
  if (e.code === 'Space' && s?.charge) fire()
}
function update(d) {
  if (panel.open) return
  s.age += d
  s.time += d
  voices = 0
  if (noticeUntil && s.time > noticeUntil) {
    $('#toast').hidden = true
    noticeUntil = 0
  }
  if (s.phase === 'aim') {
    const axis = (p, n) => +keys.has(p) - keys.has(n)
    const direction = axis('ArrowRight', 'ArrowLeft')
    if (direction) {
      arrowAge += d
      if (arrowAge > 0.23) rotateAim(holdAngle(direction, min(d, arrowAge - 0.23), fineMode()))
    }
    if (s.charge) s.power = min(1, 0.03 + (s.time - s.since) * 0.85)
    else s.power = clamp(s.power + axis('ArrowUp', 'ArrowDown') * d * 0.43, 0.03, 1)
    s.pull = 0.017 + (s.charge ? s.power * 0.2 : 0)
    if (
      s.charge ||
      keys.has('ArrowUp') ||
      keys.has('ArrowDown') ||
      keys.has('KeyE') ||
      keys.has('KeyQ') ||
      keys.has('KeyD') ||
      keys.has('KeyA') ||
      keys.has('KeyW') ||
      keys.has('KeyS')
    ) {
      s.elev = clamp(s.elev + axis('KeyE', 'KeyQ') * d * 0.76, 0, (76 * PI) / 180)
      tip(s.side + axis('KeyD', 'KeyA') * d * 1.1, s.high + axis('KeyW', 'KeyS') * d * 1.1)
    }
  } else if (s.phase === 'cpu') {
    if (!s.waiting && s.age > 1.35) fire()
  } else if (s.phase === 'strike') {
    let k = s.age / 0.265
    s.pull = (0.04 + 0.17 * s.power) * min(1, max(0, 1 - (k - 0.66) / 0.34), 0.17 + k * 1.63)
    if (k >= 1) {
      sound('cue', s.power * 4, g.cue.x)
      g.shoot(s.aim, s.power, s.side, s.high, s.elev,s.skill||0)
      acc = 0
      stage('roll')
    }
  } else if (s.phase === 'roll') {
    acc += d
    while (acc >= dt) {
      acc -= dt
      if (!g.step()) {
        settle()
        break
      }
    }
  }
}
// A paused table needs neither a render nor an uncapped empty callback loop.
let suspended = false
panel.addEventListener('close', () => {
  if (!suspended) return
  suspended = false
  clock = performance.now()
  requestAnimationFrame(frame)
})
function advance() {
  const now = performance.now()
  const d = clamp((now - clock) / 1000, 0, 0.12)
  clock = now
  update(d)
  return d
}
const metering = () => !meter.hidden && !document.hidden && !panel.open
function drawUncapped() {
  const d = advance()
  return render(g,s,d)
}
function displayRate(fps,raf) {
  meter.textContent = String(fps)
  meter.dataset.rate = ' GPU FPS · rAF ' + raf
}
function frame() {
  const probe = frameMeter()
  if (panel.open) {
    probe?.stop()
    meterStart = 0
    suspended = true
    return
  }
  if (metering() && probe?.tick(drawUncapped,metering,displayRate)) {
    requestAnimationFrame(frame)
    return
  }
  probe?.stop()
  if (canRender() && drawUncapped()) {
    submitted()
    if (metering() && probe?.finishDirect()) {
      meter.dataset.rate=' FPS · 同步'
      countFrame()
    }
  } else if (!probe) advance()
  requestAnimationFrame(frame)
}
init()
  .then(() => {
    start('menu')
    net?.init()
    render(g, s, 0)
    $('#loading').hidden = true
    requestAnimationFrame(frame)
  })
  .catch((e) => {
    console.error(e)
    $('#loading').classList.add('failed')
    $('#loading').textContent = '载入失败 · ' + e.message
  })
