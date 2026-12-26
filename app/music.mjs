const tracks = [
  ['George Street Shuffle', 'george', 'USUAN1300035'],
  ['Night on the Docks - Sax', 'docks', 'USUAN1100137'],
  ['Jazz Brunch', 'brunch', 'USUAN1700074'],
]
export function setupMusic(unlock, fill) {
  const $ = (s) => document.querySelector(s)
  const row = $('#volume').parentElement
  row.firstChild.textContent = '音效'
  row.insertAdjacentHTML(
    'afterend',
    `
    <label class="row">音乐<input type="range" id="musicLevel" min="0" max="100"></label>
    <section id="jazz">
      <div><button id="muteMusic"></button><span id="song"></span><button id="nextSong">下一首</button></div>
    </section>`,
  )
  $('#pausemenu').insertAdjacentHTML('beforeend', '<button id="creditsOpen">制作人员</button>')
  document.body.insertAdjacentHTML(
    'beforeend',
    `
    <dialog id="credits" aria-labelledby="creditsHeading">
      <h2 id="creditsHeading">音乐制作</h2>
      <p>Kevin MacLeod · incompetech.com</p>
      ${tracks.map(([name, , id]) => `<a target="_blank" rel="noopener" href="https://incompetech.com/music/royalty-free/index.html?isrc=${id}">${name}</a>`).join('')}
      <p>原曲 · 游戏内动态音量</p>
      <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">Creative Commons Attribution 4.0</a>
      <form method="dialog"><button>返回设置</button></form>
    </dialog>`,
  )
  $('#creditsOpen').onclick = () => $('#credits').showModal()
  const player = new Audio(),
    slider = $('#musicLevel'),
    toggle = $('#muteMusic')
  player.preload = 'none'
  let idx = 0,
    muted = localStorage.musicMuted === '1',
    gain,
    envelope,
    ctx,
    failures = 0
  slider.value = localStorage.musicLevel ?? 26
  function show() {
    fill(slider)
    toggle.textContent = muted ? '开启' : '静音'
    toggle.setAttribute('aria-pressed', String(muted))
    $('#song').textContent = tracks[idx][0]
    if (gain)
      gain.gain.setTargetAtTime(muted ? 0 : (+slider.value / 100) * 0.42, ctx.currentTime, 0.06)
  }
  function play() {
    if (!ctx || muted || !+slider.value || document.hidden) {
      player.pause()
      return
    }
    if (!player.hasAttribute('src')) player.src = '/music/' + tracks[idx][1] + '.mp3'
    player.play().catch((e) => {
      if (e.name === 'NotAllowedError') $('#song').textContent = '点击下一首播放'
    })
  }
  function next() {
    idx = (idx + 1) % tracks.length
    player.src = '/music/' + tracks[idx][1] + '.mp3'
    show()
    play()
  }
  player.onended = next
  player.onplaying = () => (failures = 0)
  player.onerror = () => {
    if (++failures < tracks.length) next()
    else $('#song').textContent = '暂时无法播放'
  }
  toggle.onclick = () => {
    muted = !muted
    localStorage.musicMuted = muted ? '1' : '0'
    show()
    play()
  }
  slider.oninput = () => {
    muted = false
    localStorage.musicMuted = '0'
    localStorage.musicLevel = slider.value
    show()
    play()
  }
  $('#nextSong').onclick = () => {
    muted = false
    localStorage.musicMuted = '0'
    next()
  }
  document.addEventListener('visibilitychange', play)
  function begin() {
    document.removeEventListener('pointerdown', begin, true)
    document.removeEventListener('keydown', begin, true)
    unlock()
    play()
  }
  document.addEventListener('pointerdown', begin, true)
  document.addEventListener('keydown', begin, true)
  show()
  return {
    attach(ac) {
      ctx = ac
      gain = ac.createGain()
      envelope = ac.createGain()
      gain.gain.value = 0
      ac.createMediaElementSource(player).connect(gain).connect(envelope).connect(ac.destination)
      show()
      play()
    },
    duck() {
      const t = ctx.currentTime
      envelope.gain.cancelScheduledValues(t)
      envelope.gain.setTargetAtTime(0.48, t, 0.026)
      envelope.gain.setTargetAtTime(1, t + 1.25, 0.45)
    },
  }
}
