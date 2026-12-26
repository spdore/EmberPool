import { test } from 'node:test'
import assert from 'node:assert/strict'
import { guides } from '../app/guides.mjs'
import { Game, table } from '../app/game.mjs'
import { dragAngle, tapAngle, holdAngle, sightPitch, railFrame, lookAhead } from '../app/aim.mjs'
test('coarse and fine motion are linear, reversible and 60:1', () => {
  assert(Math.abs(dragAngle(100, false) - dragAngle(100, true) * 60) < 1e-12)
  assert(Math.abs(tapAngle(1, false) - 60 * tapAngle(1, true)) < 1e-12)
  assert(Math.abs(holdAngle(1, 1, false) - 60 * holdAngle(1, 1, true)) < 1e-12)
  assert(Math.abs((dragAngle(1, true) * 180) / Math.PI - 0.002) < 1e-12)
  for (let fine of [true, false]) {
    let a = 1.23
    for (let i = 0; i < 500; i++) a += dragAngle(1, fine)
    a += dragAngle(-500, fine)
    assert(Math.abs(a - 1.23) < 1e-10)
    assert.equal(tapAngle(-1, fine), -tapAngle(1, fine))
    assert(Math.abs(holdAngle(1, 1, fine) - holdAngle(1, 1 / 144, fine) * 144) < 1e-12)
  }
})
test('sight line clears cushion at 360 azimuths on both tables with ball frozen to rail', () => {
  for (let t of [table(true), table(false)])
    for (let edge of [1, -1])
      for (let spot of [0, 0.5, 0.9])
        for (let b of [
          { x: edge * (t.w - t.r), z: spot * t.l },
          { x: spot * t.w, z: edge * (t.l - t.r) },
        ]) {
          for (let degree = 0; degree < 360; degree++) {
            let az = (degree * Math.PI) / 180,
              pitch = sightPitch(t, b, az, 0.084)
            const dirX = -Math.sin(az),
              dirZ = Math.cos(az)
            const d = Math.min(
              (t.w - Math.sign(dirX) * b.x) / Math.abs(dirX),
              (t.l - Math.sign(dirZ) * b.z) / Math.abs(dirZ),
            )
            const margin = d * Math.sin(pitch) - (0.053 - t.r) * Math.cos(pitch)
            assert(margin > 0.72 * t.r)
            for (let zoom of [0.48, 1.22, 1.96]) {
              let frame = railFrame(t, b, az, zoom * t.l, pitch)
              let offset = lookAhead(frame.dist, pitch, frame.dist, frame.limit)
              let projected = (offset * Math.sin(pitch)) / (frame.dist + offset * Math.cos(pitch))
              let y = 0.5 + projected / (2 * Math.tan((frame.fov * Math.PI) / 360))
              assert(y < 0.741 && y >= 0.5)
            }
          }
        }
})
test('fresh chalk improves spin, with no centre strike power bonus', () => {
  for (let side of [0, 0.5, 0.95]) {
    let full = new Game(),
      dry = new Game()
    assert.ok(full.applyChalk())
    dry.chalk = 0
    for (let g of [full, dry]) g.shoot(0.32, 0.84, side, 0, 0)
    assert.equal(full.cue.vx, dry.cue.vx)
    assert.equal(full.cue.vz, dry.cue.vz)
    if (side) assert(full.cue.spin > dry.cue.spin)
    else assert.equal(full.cue.spin, dry.cue.spin)
    assert(full.chalk < 1 && dry.chalk === 0)
  }
})
test('chalk-aware preview matches the actual first impact and does not consume powder', () => {
  for (let sn of [false, true])
    for (let amount of [0, 0.3, 1]) {
      let g = new Game(sn)
      g.chalk = amount
      const args = [0.175, 0.59, -0.71, 0.09, 0.73]
      let p = g.preview(...args)
      assert.equal(g.chalk, amount)
      let stop = false
      g.sound = () => (stop = true)
      g.shoot(...args)
      while (!stop && g.step()) {}
      assert.equal(g.cue.x, p.x)
      assert.equal(g.cue.z, p.z)
    }
})
test('raised-cue guide points match the full 360 Hz solver through contact', () => {
  for (const sn of [false, true]) {
    for (let i = 0; i < 48; i++) {
      const g = new Game(sn)
      g.chalk = (i % 9) / 8
      const args = [
        i % 3 ? Math.sin(7 * i) * 2.4 : 0,
        0.05 + (0.95 * ((i * 7) % 13)) / 12,
        0.8 * Math.sin(i),
        0.45 * Math.cos(i),
        0.09 + (1.19 * (i % 16)) / 15,
      ]
      const predicted = g.preview(...args)
      let contact = false
      g.sound = () => {
        contact = true
      }
      g.shoot(...args)
      const actual = []
      for (let k = 0; k < 1200; k++) {
        if (k % 9 === 0) actual.push([g.cue.x, g.cue.z])
        if (!g.step() || contact) break
      }
      actual.push([g.cue.x, g.cue.z])
      assert.deepEqual(predicted.points, actual)
      assert.equal(predicted.first, g.shot.first)
    }
  }
})
test('CPU shot cannot consume player chalk', () => {
  let g = new Game()
  g.turn = 1
  g.chalk = 0.53
  g.shoot(0, 0.61, 0.7, 0.15, 0.2)
  assert.equal(g.chalk, 0.53)
})

test('half-table guide retains 85% per stroke regardless of spin and elevation; each seat has three refills', async () => {
  for (const sn of [true, false]) {
    const g = new Game(sn)
    g.b.length = 1
    const check = (n) => {
      const { main } = guides(g, 0)
      assert.equal(main.length, n ? 8 : 0)
      if (n) assert.ok(Math.abs(Math.hypot(main[2]-main[0],main[3]-main[1]) - g.t.l * n) < 1e-6)
    }
    check(0)
    for (let i = 0; i < 3; i++) {
      assert.ok(g.applyChalk())
      assert.equal(g.applyChalk(), false)
      check(1)
      for (let j = 1; j <= 30; j++) {
        g.shoot(0, 0.5, i === 1 ? 0.9 : 0, 0, i === 2 ? 1 : 0)
        const expected = j >= 29 ? 0 : 0.85 ** j
        assert.ok(Math.abs(g.chalk - expected) < 1e-12)
        check(expected)
      }
    }
    assert.equal(g.applyChalk(), false)
    g.turn = 1
    assert.ok(g.applyChalk())
    assert.deepEqual(g.uses, [0, 2])
  }
})
test('first contact in range gets a two-diameter cut guide on both tables', async () => {
  for (const sn of [false, true]) {
    const g = new Game(sn),
      { r, l } = g.t
    g.b.length = 2
    g.applyChalk()
    const ball = g.b[1]
    const check = () => {
      const { main,top } = guides(g, 0)
      return [main,top].filter(a=>a.length)
    }
    Object.assign(ball, { x: g.cue.x + r, z: g.cue.z - l - Math.sqrt(3) * r })
    let lines = check()
    assert.equal(lines.length, 2)
    assert.ok(Math.abs(Math.hypot(lines[1][2]-lines[1][0],lines[1][3]-lines[1][1]) - 4 * r) < 1e-8)
    assert.ok(Math.abs((lines[1][2]-lines[1][0])/(4*r) - 0.5) < 1e-8)
    ball.z -= 0.001
    assert.equal(check().length, 1)
    ball.z += 0.01
    assert.equal(check().length, 2)
    g.shoot(0, 0.4)
    assert.equal(check().length, 1)
    g.applyChalk()
    assert.equal(check().length, 2)
    ball.off = true
    assert.equal(check().length, 1)
    const {main,top}=guides(g,Math.PI/2)
    assert.equal(main.length,8)
    assert.equal(top.length,0)
    assert(Math.hypot(main[2]-main[0],main[3]-main[1])<l)
  }
})
test('the displayed massé curve is generated by the solver and truncated to chalk reach',()=>{
  const g=new Game()
  g.applyChalk()
  const s={power:.64,side:.83,high:0,elev:Math.PI/3}
  const {main}=guides(g,0,'',s)
  const {points}=g.preview(0,s.power,s.side,s.high,s.elev)
  assert(main.length>16)
  let d=0
  for(let i=0;i<main.length;i+=8){
    assert.deepEqual(main.slice(i,i+2),points[i/8])
    d+=Math.hypot(main[i]-main[i+2],main[i+1]-main[i+3])
  }
  assert(d<=g.t.l+g.t.r+1e-6)
  assert(main.at(-6)<-.1)
  assert.equal(g.chalk,1)
})
