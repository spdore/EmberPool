import { Game, dt } from '../app/game.mjs'
import { cpu, options, planShot } from '../app/ai.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
test('opponent snapshots isolate the renderer and preserve the shot and legal placement', () => {
  for (const sn of [false, true]) {
    const g = new Game(sn)
    event(g, 0, [0])
    assert.equal(g.turn, 1)
    assert.ok(g.hand)
    g.sound = () => {}
    g.cue.visual = () => {}
    g.cue.view = { o: { render: () => {} } }
    const snapshot = structuredClone(g.fork())
    assert.equal(snapshot.b[0].view, null)
    const seeded = () => {
      let seed = 4231
      return () => (seed = (seed * 16807) % 2147483647) / 2147483647
    }
    const { a, p, x, z } = planShot(snapshot, seeded())
    assert.ok(g.valid(x, z))
    const expected = cpu(g, seeded())
    assert.deepEqual([a, p, x, z], [expected.a, expected.p, g.cue.x, g.cue.z])
  }
})
function event(g, first, pots, railIds = []) {
  g.shot = { on: g.on(), pots, first, rails: new Set(railIds) }
  for (let n of pots) g.b.find((b) => !b.off && b.n === n).off = true
  return g.settle()
}
test('opening pots leave groups open, subsequent legal shot assigns both', () => {
  let g = new Game()
  event(g, 1, [3])
  assert.deepEqual(g.groups, [null, null])
  event(g, 10, [10])
  assert.deepEqual(g.groups, [1, 0])
  assert.deepEqual(g.score, [1, 1])
  assert.equal(g.turn, 0)
  event(g, 4, [4])
  assert.equal(g.hand, 'all')
  assert.equal(g.turn, 1)
  assert.deepEqual(g.score, [1, 2])
})
test('break scratch and early black', () => {
  let g = new Game()
  event(g, 1, [0, 8])
  assert.equal(g.hand, 'line')
  assert.equal(g.turn, 1)
  assert(!g.cue.off && g.cue.z >= g.t.baulk)
  assert(!g.b.find((b) => b.n === 8).off)
  event(g, 8, [8])
  assert.equal(g.win, 0)
})
test('no rail after contact, four different object balls must hit rails on break', () => {
  for (let ids of [
    [1, 2, 3, 0],
    [1, 2, 3, 4],
  ]) {
    let g = new Game()
    event(g, 1, [], ids)
    assert.equal(g.hand, ids.includes(0) ? 'line' : '')
    event(g, 2, [])
    assert.equal(g.hand, 'all')
  }
})
test('last solid with 8 is early, legal 8 wins unless cue also falls', () => {
  for (let n of [0, 1, 2]) {
    let g = new Game()
    g.breaking = false
    event(g, 1, [1, 2, 3, 4, 5, 6])
    if (n === 0) event(g, 7, [7, 8])
    else {
      event(g, 7, [7])
      assert.equal(g.on(), 2)
      event(g, 8, n === 1 ? [8] : [0, 8])
    }
    assert.equal(g.win, n === 1 ? 0 : 1)
  }
})
test('15 reds, all black, clearance, maximum 147', () => {
  let g = new Game(true)
  for (let i = 0; i < 15; i++) {
    event(g, 1, [1])
    assert.equal(g.target, 0)
    event(g, 7, [7])
    assert(!g.b[6].off)
  }
  for (let i = 2; i <= 7; i++) {
    assert.equal(g.on(), i)
    event(g, i, [i])
    assert(g.b[i - 1].off)
  }
  assert.deepEqual(g.score, [147, 0])
  assert.equal(g.win, 0)
})
test('foul points, multi-red pot, cue ball D and respot colours', () => {
  let g = new Game(true)
  event(g, 1, [1, 1])
  assert.equal(g.score[0], 2)
  event(g, 5, [0, 7])
  assert.equal(g.score[1], 7)
  assert(!g.b[6].off)
  assert.equal(g.hand, 'D')
  assert(g.valid(g.cue.x, g.cue.z))
  assert.equal(g.on(), 1)
  event(g, 0, [])
  assert.equal(g.score[0], 6)
})
test('black tiebreak and final foul', () => {
  let g = new Game(true)
  g.target = 7
  g.score = [0, 7]
  event(g, 7, [7])
  assert.equal(g.target, 7)
  assert.equal(g.hand, 'D')
  assert.equal(g.win, null)
  assert(!g.b[6].off)
  event(g, 0, [])
  assert.equal(g.win, 0)
  assert.equal(g.score[0], 14)
})
test('massé path, side spin reversal and preview does not mutate live world', () => {
  for (let side of [-1, 1]) {
    let g = new Game()
    g.b.length = 1
    let z = g.cue.z,
      path = g.preview(0, 0.64, side * 0.83, 0, Math.PI / 3)
    assert.equal(g.cue.z, z)
    assert(path.x * side < -0.35)
    g.shoot(0, 0.64, side * 0.83, 0, Math.PI / 3)
    for (let i = 0; i < 260; i++) g.step()
    assert(g.cue.x * side < -0.26)
  }
})
test('front and back spin affect travel after a centre collision', () => {
  let run = (sy) => {
    let g = new Game()
    g.b.length = 2
    g.b[1].z = 0.3
    g.shoot(0, 0.55, 0, sy)
    for (let j = 0; j < 165; j++) g.step()
    return g.cue.z
  }
  assert(run(-0.97) > run(0))
  assert(run(0.97) < run(0))
})
test('both opening lines hit a valid ball for player and CPU', () => {
  for (let sn of [true, false])
    for (let seed of [0, 0.5, 0.999]) {
      let g = new Game(sn),
        { a, p } = cpu(g, () => seed)
      g.shoot(a, p)
      while (g.step()) {}
      assert.equal(g.shot.first, 1)
      assert(!g.settle().foul)
    }
})
test('object can be potted into all six pockets from centre', () => {
  for (let sn of [true, false])
    for (let i = 0; i < 6; i++) {
      let g = new Game(sn)
      g.b.length = 2
      let p = g.t.pockets[i],
        v = Math.hypot(p.x, p.z),
        b = g.b[1]
      Object.assign(b, {
        x: 0,
        z: 0,
        vx: (1.35 * p.x) / v,
        vz: (1.35 * p.z) / v,
        rx: (1.35 * p.x) / v,
        rz: (1.35 * p.z) / v,
      })
      g.cue.x = 0.3
      g.shoot(0, 0.03)
      g.cue.off = true
      while (g.step()) {}
      assert(b.off)
    }
})
