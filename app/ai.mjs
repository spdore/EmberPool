import { Game, angle, clamp } from './game.mjs'
import {strategy} from './skills.mjs'
const { hypot: H, sin: S, cos: C, abs: A, sqrt, min, max, PI } = Math
export function trace(g, a, from = g.cue, skip = null) {
  const x = S(a),
    z = -C(a),
    r = g.t.r
  let dist = 8,
    hit = null,
    rail = null
  for (let b of g.b) {
    if (b === from || b === skip || b.off) continue
    let u = b.x - from.x,
      v = b.z - from.z,
      t = x * u + z * v,
      h = x * v - z * u
    if (t <= 0 || A(h) >= 2 * r) continue
    t -= sqrt(4 * r * r - h * h)
    if (t < dist) {
      hit = b
      dist = max(0, t)
    }
  }
  for (let q of g.t.rails) {
    let nx = q.dz / sqrt(q.d2),
      nz = -q.dx / sqrt(q.d2),
      dot = x * nx + z * nz
    if (A(dot) < 1e-8) continue
    let t = ((q.x - from.x) * nx + (q.z - from.z) * nz - Math.sign(dot) * r) / dot
    if (t < 0 || t > dist) continue
    let h = ((from.x + t * x - q.x) * q.dx + (from.z + t * z - q.z) * q.dz) / q.d2
    if (h >= 0 && h <= 1) {
      dist = t
      hit = null
      rail = angle(x - 2 * dot * nx, z - 2 * dot * nz)
    }
  }
  for (let p of g.t.pockets) {
    let u = p.x - from.x,
      v = p.z - from.z,
      t = x * u + z * v,
      h = x * v - z * u
    if (t > 0 && A(h) < p.R && t < dist) {
      dist = t
      hit = null
      rail = null
    }
  }
  return { dist, x: from.x + x * dist, z: from.z + z * dist, hit, rail }
}
function clear(g, b, p) {
  let x = p.x - b.x,
    z = p.z - b.z,
    d = x * x + z * z
  for (let c of g.b) {
    if (c === b || c.off || !c.n) continue
    let t = clamp(((c.x - b.x) * x + (c.z - b.z) * z) / d, 0, 1)
    if (H(c.x - b.x - t * x, c.z - b.z - t * z) < 1.99 * g.t.r) return false
  }
  return true
}
export function options(g) {
  const B = g.b.filter((b) => g.legal(b.n) && !b.off),
    r = g.t.r,
    q = g.cue,
    list = []
  if (g.breaking)
    return [
      {
        a: g.t.sn ? angle(-0.088 - q.x, -1.13 - q.z) : angle(-q.x, -g.t.l / 2 - q.z),
        p: g.t.sn ? 0.47 : 0.99,
      },
    ]
  for (let b of B) {
    let aim = angle(b.x - q.x, b.z - q.z),
      range = H(b.x - q.x, b.z - q.z)
    for (let h of [0, -0.68, 0.68, -0.92, 0.92]) {
      let a = aim + Math.asin((h * 2 * r) / range)
      if (trace(g, a).hit === b) list.push({ a, p: 0.49, cost: 10 + range + A(h) })
    }
    for (let p of g.t.pockets) {
      let u = p.x - b.x,
        v = p.z - b.z,
        d = H(u, v)
      u /= d
      v /= d
      if (!clear(g, b, p)) continue
      let x = b.x - 2 * r * u - q.x,
        z = b.z - 2 * r * v - q.z,
        t = H(x, z),
        cos = (u * x + v * z) / t
      if (cos < 0.22) continue
      let a = angle(x, z)
      if (trace(g, a).hit !== b) continue
      let power = clamp(
        ((sqrt(0.5 * t + (0.47 * d + 0.48) / cos ** 2) * 1.34 - 0.14) / 6.55) ** 0.746,
        0.23,
        0.86,
      )
      list.push({
        a,
        p: power,
        cost: t + d * 0.55 + 2 * (1 - cos) + (p.z === 0 ? A(v) : 0) - 0.06 * b.n * g.t.sn,
      })
    }
  }
  if (!list.length) {
    for (let b of B)
      for (let i of [-1, 1])
        for (let j of [0, 1]) {
          let a = j
            ? angle(2 * i * (g.t.w - r) - b.x - q.x, b.z - q.z)
            : angle(b.x - q.x, 2 * i * (g.t.l - r) - b.z - q.z)
          list.push({ a, p: 0.6, cost: 20 })
        }
  }
  return list.sort((a, b) => a.cost - b.cost)
}
export function planShot(snapshot, rand = Math.random) {
  const g = Object.assign(Object.create(Game.prototype), snapshot)
  const { a, p,skill } = cpu(g, rand)
  return { a, p,skill, x: g.cue.x, z: g.cue.z }
}

export function cpu(g, rand = Math.random) {
  if (g.hand && !g.breaking) {
    let best = Infinity,
      pt
    for (let i = 0; i < 48; i++) {
      let x = (rand() - 0.5) * (g.hand === 'D' ? 0.51 : 1.1),
        z = g.hand === 'all' ? (rand() - 0.5) * 2.3 : g.t.baulk + rand() * 0.25
      if (!g.valid(x, z)) continue
      Object.assign(g.cue, { x, z })
      let cost = options(g)[0]?.cost ?? 30
      if (cost < best) {
        best = cost
        pt = { x, z }
      }
    }
    Object.assign(g.cue, pt)
  }
  let list = options(g)
  const skill=strategy(g)
  if (g.breaking) return { ...list[0],skill, a: list[0].a + (rand() - 0.5) * 0.008 }
  let chosen = list[0],
    best = -Infinity
  for (let i = 0; i < min(list.length * 3, 27); i++) {
    let { a, p, cost } = list[i % list.length]
    a += (rand() - 0.5) * 0.009 + (cost >= 20 ? (rand() - 0.5) * 0.09 : 0)
    p *= 0.95 + rand() * 0.22
    const sim = g.fork()
    sim.shoot(a, p,0,0,0,skill)
    while (sim.step()) {}
    const { foul, keep } = sim.settle()
    let value =
      sim.win !== null
        ? sim.win === g.turn
          ? 100
          : -100
        : foul
          ? -20
          : keep
            ? 10 + sim.score[g.turn] - g.score[g.turn]
            : 0
    value -= cost * 0.08
    if (value > best) {
      best = value
      chosen = { a, p }
    }
    if (best > 9 && i >= 2) break
  }
  return { ...chosen, skill, a: chosen.a + (rand() - 0.5) * 0.012 }
}
