import { WebSocket } from 'ws'
import { Game } from '../app/game.mjs'
import { cpu } from '../app/ai.mjs'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
// Accelerate animation waits and heartbeat windows in the isolated test process.
const server = spawn(
  process.execPath,
  [
    '-e',
    `const pulse=setInterval;global.setInterval=(fn,ms)=>pulse(fn,ms===20000?250:ms);const delay=setTimeout;global.setTimeout=(fn,ms,...args)=>delay(fn,ms<24000?2:ms,...args);require('./server.cjs')`,
  ],
  { cwd: import.meta.dirname + '/dist', env: { ...process.env, PORT: 18894 }, stdio: 'inherit' },
)
let seed = 7589
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
async function connect() {
  const ws = new WebSocket('ws://127.0.0.1:18894/play', { origin: 'http://127.0.0.1:18894' })
  const queue = []
  ws.on('message', (msg) => queue.push(JSON.parse(msg)))
  await once(ws, 'open')
  return {
    send: (m) => ws.send(JSON.stringify(m)),
    next: async (type) => {
      for (let i = 0; i < 500; i++) {
        const m = queue.shift()
        if (m?.error) throw Error(m.error)
        if (m?.type === type) return m
        if (!m) await wait(4)
      }
      throw Error('timeout ' + type)
    },
  }
}
try {
  await wait(500)
  const players = [await connect(), await connect()]
  const [a, b] = players
  a.send({ type: 'create' })
  b.send({ type: 'join', code: (await a.next('seat')).code })
  await a.next('state')
  async function sync() {
    const [one, two] = await Promise.all(players.map((p) => p.next('state')))
    assert.deepEqual(one, two)
    return one
  }
  let state = await sync()
  for (const sn of [false, true]) {
    assert.equal(state.game.t.sn, sn)
    const uses = [3, 3]
    const remaining = [0, 0]
    assert.deepEqual(state.game.uses, uses)
    for (let i = 0; i < 150 && state.game.win === null; i++) {
      const g = Object.assign(new Game(sn), state.game)
      const { a: angle, p } = cpu(g, random)
      if (uses[g.turn]) {
        uses[g.turn]--
        remaining[g.turn] = 1
      }
      remaining[g.turn] *= 0.85
      if (remaining[g.turn] < 0.01) remaining[g.turn] = 0
      players[g.turn].send({ type: 'chalk', rev: state.rev })
      players[g.turn].send({
        type: 'shoot',
        rev: state.rev,
        a: angle,
        p: Math.min(1, Math.max(0.03, p)),
        x: 0,
        y: 0,
        e: 0,
        cx: g.cue.x,
        cz: g.cue.z,
      })
      const previousRev = state.rev
      state = await sync()
      assert.equal(
        state.rev,
        previousRev + 1,
        JSON.stringify({ p, angle, hand: g.hand, valid: g.valid(g.cue.x, g.cue.z) }),
      )
      assert.equal(state.game.chalk, remaining[state.game.turn])
      assert.deepEqual(state.game.uses, uses)
    }
    assert.notEqual(state.game.win, null)
    console.log('completed', sn, state.game.score)
    a.send({ type: 'vote', rev: state.rev, sn: true })
    state = await sync()
    assert.notEqual(state.game.win, null)
    b.send({ type: 'vote', rev: state.rev, sn: true })
    state = await sync()
    assert.equal(state.game.win, null)
    assert.equal(state.game.t.sn, true)
  }
  console.log('mode switch and replay passed')
} finally {
  server.kill()
}
