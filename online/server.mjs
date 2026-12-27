import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { randomBytes, randomInt } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { Game } from '../app/game.mjs'
import { available } from '../app/skills.mjs'

const types = {
  html: 'text/html; charset=utf-8',
  css: 'text/css',
  js: 'text/javascript',
  png: 'image/png',
  jpg: 'image/jpeg',
  glb: 'model/gltf-binary',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  bin: 'application/octet-stream',
}
// Only use prebuilt representations. Serving a room must never consume the
// CPU time of compressing a script or PCM bank in a request handler.
function encodingFor(header=''){
  const accepted=new Map()
  for(const token of header.toLowerCase().split(',')){
    const [name,...options]=token.trim().split(';')
    const quality=options.find(option=>/^\s*q\s*=/.test(option))
    accepted.set(name.trim(),quality?Number(quality.split('=')[1]):1)
  }
  const q=name=>accepted.get(name)??accepted.get('*')??0
  const br=q('br'),gzip=q('gzip')
  if(accepted.has('identity') && q('identity')>Math.max(br,gzip))return ''
  return br>0 && br>=gzip?'br':gzip>0?'gzip':''
}
const server = createServer((req, res) => {
  const file = req.url.split('?')[0].replace(/^\/$/, '/index.html')
  let path = 'public' + file
  let stat =
    /^\/(index\.html|style\.css|bundle\.js|opponent\.js|picture\.js|light\.bin|crest\.bin|impacts\.bin|music\/(george|brunch|docks)\.mp3|assets\/[\w-]+\.(png|jpg|ico|glb))$/.test(
      file,
    ) && statSync(path, { throwIfNoEntry: false })
  if (!stat) {
    res.writeHead(404).end()
    return
  }
  let coding=''
  if(/\.(js|css|html|bin|ico)$/.test(file)){
    res.setHeader('Vary','Accept-Encoding')
    const chosen=encodingFor(req.headers['accept-encoding'])
    if(chosen){
      const target=path+(chosen==='br'?'.br':'.gz')
      const encoded=statSync(target,{throwIfNoEntry:false})
      if(encoded && encoded.mtimeMs>=stat.mtimeMs){
        coding=chosen;path=target;stat=encoded
        res.setHeader('Content-Encoding',coding)
      }
    }
  }
  const etag = '"' + coding + '-' + stat.size + '-' + stat.mtimeMs + '"'
  res.setHeader(
    'Cache-Control',
    file.startsWith('/music/')
      ? 'public,max-age=604800'
      : file.startsWith('/assets/') || file.endsWith('.bin') || file==='/picture.js'
        ? 'public,max-age=86400'
        : 'no-cache',
  )
  res.setHeader('ETag', etag)
  if (req.headers['if-none-match'] === etag) return res.writeHead(304).end()
  const range = file.endsWith('.mp3') && req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
  const start = range ? Number(range[1]) : 0
  const end = range && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1
  if (start > end) return res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }).end()
  if(file.endsWith('.mp3'))res.setHeader('Accept-Ranges', 'bytes')
  if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + stat.size)
  res.writeHead(range ? 206 : 200, {
    'Content-Type': types[file.split('.').pop()],
    'Content-Length': end - start + 1,
    'X-Content-Type-Options': 'nosniff',
  })
  if (req.method === 'HEAD') return res.end()
  createReadStream(path, { start, end })
    .on('error', () => res.destroy())
    .pipe(res)
})
const rooms = new Map()
const hub = new WebSocketServer({
  server,
  path: '/play',
  maxPayload: 1024,
  verifyClient: ({ origin, req }) =>
    origin === (process.env.ORIGIN || 'http://' + req.headers.host),
})
function send(ws, data) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(data))
}
function broadcast(r, data) {
  for (const p of r.players) send(p.ws, data)
}
function state(r) {
  const [a, b] = r.players
  broadcast(r, {
    type: 'state',
    game: r.game,
    rev: r.rev,
    status: !b ? '等待好友加入' : !a.ws || !b.ws ? '对方掉线，等待重连' : r.busy ? '击球中' : '',
    notice: r.notice || '',
    votes: r.votes,
  })
}
function end(r, reason) {
  clearTimeout(r.timer)
  rooms.delete(r.code)
  for (const p of r.players) {
    clearTimeout(p.timeout)
    send(p.ws, { error: reason })
    p.ws?.close()
  }
}
function enter(ws, m) {
  let r = rooms.get(m.code),
    seat = 1
  if (m.type === 'create' && rooms.size < 100) {
    let code
    do code = String(randomInt(100000, 1000000))
    while (rooms.has(code))
    r = {
      code,
      players: [],
      game: Object.assign(new Game(m.sn === true, m.arcade===true), { multiplayer: true }),
      chalk: [0, 0],
      rev: 0,
      votes: [],
    }
    rooms.set(code, r)
    seat = 0
  } else if (!r) return send(ws, { error: '房间不存在或已过期' })
  else if (m.type === 'resume') {
    seat = r.players.findIndex((p) => p.token === m.token)
    if (seat < 0) return send(ws, { error: '无法恢复座位' })
  } else if (m.type !== 'join' || r.players.length !== 1) return send(ws, { error: '房间已满' })
  const p = (r.players[seat] ??= { token: randomBytes(24).toString('hex') })
  clearTimeout(p.timeout)
  const old = p.ws
  p.ws = ws
  ws.room = r
  ws.seat = seat
  send(old, { error: '该座位已在其他页面打开' })
  old?.close()
  send(ws, { type: 'seat', seat, code: r.code, token: p.token })
  state(r)
}
function action(ws, m) {
  const { room: r, seat } = ws
  if (!r) return enter(ws, m)
  if (r.players[seat].ws !== ws || rooms.get(r.code) !== r) return
  if (m.type === 'leave') return end(r, '对方已退出，房间已关闭')
  const g = r.game
  // The authoritative shot is already calculated, but its animation is
  // still playing. Duplicated inputs must not broadcast the result early.
  if (r.busy) return
  if (r.players.length !== 2 || !r.players.every((p) => p.ws) || r.rev !== m.rev)
    return state(r)
  if (g.win !== null && m.type === 'vote' && typeof m.sn === 'boolean') {
    r.votes[seat] = m.arcade===true && !m.sn ? 'skill' : m.sn
    if (r.votes[0] === r.votes[1]) {
      r.game = Object.assign(new Game(m.sn,r.votes[seat]==='skill'), { multiplayer: true })
      r.chalk = [0, 0]
      r.rev++
      r.votes = []
      r.notice = ''
    }
    return state(r)
  }
  if (g.win !== null || seat !== g.turn) return
  if (m.type === 'chalk') {
    if (g.applyChalk()) r.chalk[seat] = g.chalk
    return
  }
  if (m.type !== 'shoot') return
  const { a, p, x, y, e, cx, cz,skill=0 } = m
  if (
    ![a, p, x, y, e, cx, cz].every(Number.isFinite) ||
    !available(g,skill) ||
    Math.abs(a) > 1e6 ||
    p < 0.03 ||
    p > 1 ||
    Math.hypot(x, y) > 1.000001 ||
    e < 0 ||
    e > (76 * Math.PI) / 180 + 1e-8 ||
    (g.hand && !g.valid(cx, cz))
  )
    return state(r)
  if (g.hand) Object.assign(g.cue, { x: cx, z: cz })
  r.busy = true
  broadcast(r, { type: 'shot', a, p, x, y, e,skill, cx: g.cue.x, cz: g.cue.z, chalk: g.chalk })
  g.shoot(a, p, x, y, e,skill)
  while (g.step()) {}
  const delay = g.shot.time * 1000 + 270
  r.chalk[seat] = g.chalk
  r.notice = g.settle().notice
  g.chalk = r.chalk[g.turn]
  r.rev++
  r.timer = setTimeout(() => {
    r.busy = false
    state(r)
  }, delay)
}
hub.on('connection', (ws) => {
  if (hub.clients.size > 240) return ws.close()
  ws.alive = true
  ws.limit = 30
  ws.on('pong', () => (ws.alive = true))
  ws.on('error', () => ws.terminate())
  ws.on('message', (raw) => {
    if (--ws.limit < 0) return ws.close()
    let m
    try {
      m = JSON.parse(raw)
    } catch {
      return ws.close()
    }
    if (m && typeof m === 'object') action(ws, m)
  })
  ws.on('close', () => {
    const r = ws.room,
      p = r?.players[ws.seat]
    if (!p || p.ws !== ws || rooms.get(r.code) !== r) return
    p.ws = null
    state(r)
    p.timeout = setTimeout(() => end(r, '重连超时，房间已关闭'), 300000)
  })
})
setInterval(() => {
  for (const ws of hub.clients) {
    if (!ws.alive || (!ws.room && ws.unassigned)) {
      ws.terminate()
      continue
    }
    ws.unassigned = true
    ws.alive = false
    ws.ping()
    ws.limit = 30
  }
}, 20000).unref()
server.listen(Number(process.env.PORT || 8080), process.env.HOST || '127.0.0.1')
