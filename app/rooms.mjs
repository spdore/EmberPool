const $ = (s) => document.querySelector(s)
export function lobby({ start, receive, freeze }) {
  const home = $('#home')
  home.insertAdjacentHTML(
    'beforeend',
    `
 <div id="modes" class="choice"><button id="solo">人机对战</button><button id="duo">双人对战</button></div>
 <div id="roomEntry" hidden><button id="create">创建房间</button>
 <form id="join"><input required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="六位房间码" aria-label="房间码"><button>加入</button></form></div>
 <button id="previous" hidden>‹ 返回</button><output id="message"></output>`,
  )
  document.body.insertAdjacentHTML(
    'beforeend',
    '<aside id="room" hidden><button id="code" title="复制房间码"></button><span></span><button id="leave">退出房间</button></aside>',
  )
  $('#again').insertAdjacentHTML(
    'afterend',
    '<button class="gold" id="switch"></button><button id="thirdMode" class="gold"></button><output id="votes"></output>',
  )
  $('#quit').hidden = true
  document.body.insertAdjacentHTML(
    'beforeend',
    `
    <dialog id="exitCheck" aria-labelledby="exitTitle" aria-describedby="exitDetail">
      <h2 id="exitTitle">返回球房？</h2>
      <p id="exitDetail"></p>
      <div><button id="stay" autofocus>取消</button><button id="confirmLeave">确认退出</button></div>
    </dialog>`,
  )
  const check = $('#exitCheck')
  function confirmExit() {
    $('#exitTitle').textContent = socket ? '退出房间？' : '返回球房？'
    $('#exitDetail').textContent = socket
      ? '退出后房间将关闭，双方都将离开本局。'
      : '退出后本局进度将丢失。'
    check.showModal()
  }
  $('#stay').onclick = () => check.close()
  $('#confirmLeave').onclick = () => leave()
  $('#full').onchange = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen()
  document.onfullscreenchange = () => ($('#full').checked = !!document.fullscreenElement)
  let socket, retry, auth, creating, rev
  const room = $('#room'),
    status = $('#room span'),
    msg = $('#message')
  function menu(page = '', text = '') {
    creating = page === 'create'
    $('#modes').hidden = !!page
    $('#eight').parentElement.hidden = !['solo', 'create'].includes(page)
    $('#roomEntry').hidden = page !== 'duo'
    $('#previous').hidden = !page
    msg.textContent = text || (creating ? '选择球桌，创建房间' : '')
  }
  $('#solo').onclick = () => menu('solo')
  $('#duo').onclick = () => menu('duo')
  $('#previous').onclick = () => menu(creating ? 'duo' : '')
  $('#create').onclick = () => menu('create')
  $('#join').onsubmit = (e) => {
    e.preventDefault()
    connect({ type: 'join', code: $('#join input').value })
  }
  for (const [id, sn] of [
    ['eight', false],
    ['skill',false],
    ['snooker', true],
  ]) {
    $('#' + id).onclick = () =>
      creating ? connect({ type: 'create', sn,arcade:id==='skill' }) : start(sn ? 'sn' : id)
  }
  function send(m) {
    if (socket?.readyState === 1) socket.send(JSON.stringify({ ...m, rev }))
  }
  function leave(text = '') {
    check.close()
    clearTimeout(retry)
    send({ type: 'leave' })
    const old = socket
    socket = auth = null
    old?.close()
    sessionStorage.removeItem('emberSeat')
    room.hidden = true
    start('menu')
    menu('', text)
  }
  $('#leave').onclick = confirmExit
  $('#code').onclick = async () => {
    if (auth) {
      await navigator.clipboard.writeText(auth.code)
      $('#code').textContent = '已复制 ' + auth.code
    }
  }
  function connect(m) {
    clearTimeout(retry)
    menu('connecting', '正在连接球房…')
    const ws = (socket = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/play',
    ))
    ws.onopen = () => ws.send(JSON.stringify(m))
    ws.onclose = () => {
      if (socket !== ws) return
      if (!auth) return leave('连接失败，请重试')
      freeze()
      status.textContent = '正在重连…'
      retry = setTimeout(() => connect(auth), 1500)
    }
    ws.onmessage = (event) => {
      if (socket !== ws) return
      const data = JSON.parse(event.data)
      if (data.error) return leave(data.error)
      if (data.type === 'seat') {
        auth = { type: 'resume', code: data.code, token: data.token, seat: data.seat }
        sessionStorage.emberSeat = JSON.stringify(auth)
        $('#code').textContent = '房间 ' + data.code
        return
      }
      if (data.type === 'state') {
        room.hidden = false
        rev = data.rev
        const { game, status: info, votes } = data
        status.textContent =
          (game.t.sn ? '斯诺克' : game.arcade?'绝技八球':'中式八球') +
          ' · ' +
          (info ||
            (game.win !== null ? '本局结束' : game.turn === auth.seat ? '你来击球' : '对方回合'))
        const mine = votes[auth.seat],
          other = votes[1 - auth.seat]
        $('#votes').textContent =
          other!=null
            ? '对方选择了' + (other==='skill'?'绝技八球':other ? '斯诺克' : '中式八球') + '，请选择相同模式继续'
            : mine!=null
              ? '已选' + (mine==='skill'?'绝技八球':mine ? '斯诺克' : '中式八球') + '，等待对方确认'
              : ''
      }
      receive(data, auth.seat)
    }
  }
  return {
    get active() {
      return !!socket
    },
    get seat() {
      return auth?.seat ?? 0
    },
    init() {
      menu()
      if (sessionStorage.emberSeat) {
        try {
          const saved=JSON.parse(sessionStorage.emberSeat)
          if(saved.type!=='resume' || !/^\d{6}$/.test(saved.code) || !saved.token)throw Error()
          auth=saved
          connect(auth)
        }catch{
          sessionStorage.removeItem('emberSeat')
        }
      }
    },
    confirmExit,
    get confirming() {
      return check.open
    },
    send,
    replay(sn,arcade=false) {
      if (socket) send({ type: 'vote', sn,arcade })
      else start(sn ? 'sn' : arcade?'skill':'eight')
    },
  }
}
