// Metres, seconds. x crosses the cloth and z runs toward baulk.
import {arm,trigger,attract} from './skills.mjs'
export const dt = 1 / 360
const { hypot: H, abs: A, cos: C, sin: S, atan2, PI, max, min, sqrt } = Math
export const clamp = (v, a, b) => min(b, max(a, v))
export const angle = (x, z) => atan2(x, -z)
export const group = (n) => (n === 8 ? 2 : +(n > 8))
export function table(sn) {
  const w = sn ? 0.889 : 0.635,
    l = 2 * w,
    r = sn ? 0.02625 : 0.028575,
    baulk = sn ? l - 0.737 : l / 2
  const jaws = [],
    pockets = [],
    gap = sn ? 0.066 : 0.071,
    side = sn ? 0.053 : 0.059
  for (let a of [-1, 1]) {
    pockets.push({ x: a * (w + 0.021), z: 0, R: side * 0.95 })
    for (let b of [-1, 1]) {
      pockets.push({ x: a * (w + 0.006), z: b * (l + 0.006), R: gap * 0.845 })
      jaws.push(
        [a * w, b * side, a * w, b * (l - gap)],
        [0, b * l, a * (w - gap), b * l],
        [a * w, b * side, a * (w + 0.051), b * (side - 0.012)],
        [a * w, b * (l - gap), a * (w + 0.053), b * (l - gap + 0.041)],
        [a * (w - gap), b * l, a * (w - gap + 0.041), b * (l + 0.053)],
      )
    }
  }
  const rails = jaws.map(([x, z, u, v]) => ({
    x,
    z,
    dx: u - x,
    dz: v - z,
    d2: (u - x) ** 2 + (v - z) ** 2,
  }))
  return { w, l, r, pockets, rails, gap, side, baulk, sn }
}
function reset(b, x, z) {
  Object.assign(b, { x, z, vx: 0, vz: 0, rx: 0, rz: 0, spin: 0, off: false })
  return b
}
export class Game {
  constructor(sn = false, arcade = false) {
    this.t = table(sn)
    this.arcade = !!arcade && !sn
    this.cool = [Array(5).fill(0), Array(5).fill(0)]
    this.energy = [3,3]
    this.b = []
    this.turn = 0
    this.score = [0, 0]
    this.groups = [null, null]
    this.target = 1
    this.breaking = true
    this.chalk = 0
    this.uses = [3, 3]
    this.hand = sn ? 'D' : ''
    this.win = null
    this.streak = 0
    const { r, l, baulk } = this.t
    const add = (n, x, z) => this.b.push(reset({ id: this.b.length, n, sx: x, sz: z }, x, z))
    add(0, sn ? -0.142 : 0, sn ? baulk + 0.073 : l / 2 + 0.04)
    if (sn) {
      add(2, 0.292, baulk)
      add(3, -0.292, baulk)
      add(4, 0, baulk)
      add(5, 0, 0)
      add(6, 0, -l / 2)
      add(7, 0, -l + 0.324)
    }
    const order = [1, 10, 3, 11, 8, 5, 2, 15, 7, 12, 9, 4, 13, 14, 6]
    for (let i = 0; i < 5; i++)
      for (let j = 0; j <= i; j++)
        add(
          sn ? 1 : order.shift(),
          (j - i / 2) * (2 * r + 0.00014),
          -l / 2 - (sn ? 2 * r + 0.003 : 0) - i * (sqrt(3) * r + 0.00012),
        )
  }
  applyChalk() {
    if (this.chalk >= 1 || this.uses[this.turn] <= 0) return false
    this.uses[this.turn]--
    this.chalk = 1
    return true
  }
  get cue() {
    return this.b[0]
  }
  remaining(g) {
    return this.b.filter((b) => !b.off && b.n && group(b.n) === g).length
  }
  on() {
    let g = this.groups[this.turn]
    return this.t.sn ? this.target : g === null ? -1 : this.remaining(g) ? g : 2
  }
  legal(n, on = this.on()) {
    return (
      !!n && (this.t.sn ? (on === 0 ? n > 1 : n === on) : on === -1 ? n !== 8 : group(n) === on)
    )
  }
  valid(x, z, ignore = this.cue, hand = this.hand) {
    const { w, l, r, baulk, pockets } = this.t
    return (
      A(x) <= w - r &&
      A(z) <= l - r &&
      (!hand || hand === 'all' || (z >= baulk && (hand !== 'D' || H(x, z - baulk) <= 0.292))) &&
      !pockets.some((p) => H(p.x - x, p.z - z) < p.R + 0.009) &&
      !this.b.some((b) => b !== ignore && !b.off && H(b.x - x, b.z - z) < 2 * r + 0.00015)
    )
  }
  place(b, x, z, hand = '') {
    if (!this.valid(x, z, b, hand)) {
      let found = false
      if (this.t.sn && b.n > 1)
        for (let n = 7; n >= 2; n--) {
          const p = this.b[n - 1]
          if (this.valid(p.sx, p.sz, b, '')) {
            x = p.sx
            z = p.sz
            found = true
            break
          }
        }
      if (!found)
        search: for (let d = 0.003; d < 4; d += 0.008)
          for (let a = 0; a < 6.284; a += 0.012 / d) {
            let u = x + d * S(a),
              v = z - d * C(a)
            if (this.valid(u, v, b, hand)) {
              x = u
              z = v
              break search
            }
          }
    }
    reset(b, x, z)
  }
  fork() {
    return Object.assign(Object.create(Game.prototype), this, {
      // Simulations and worker messages must never retain meshes, textures
      // or the per-ball rotation callback from the live scene.
      b: this.b.map((b) => ({ ...b, visual: null, view: null })),
      sound: null,
      score: [...this.score],
      energy: [...this.energy],
      cool: this.cool.map(a=>[...a]),
      shot: this.shot ? {...this.shot,rails:new Set(this.shot.rails),pots:[...this.shot.pots]} : null,
      uses: [...this.uses],
      groups: [...this.groups],
    })
  }
  // Trace a raised cue with the same sliding friction integrator as the shot.
  preview(a, p, sx, sy, e) {
    const sim = this.fork(),
      points = [],
      b = sim.cue
    sim.shoot(a, p, sx, sy, e)
    let stop = false
    sim.sound = () => {
      stop = true
    }
    for (let k = 0; k < 1200; k++) {
      if (k % 9 === 0) points.push([b.x, b.z])
      if (!sim.step(true) || stop) break
    }
    points.push([b.x, b.z])
    const hitId = sim.shot.hitId
    const hit = sim.b[hitId]
    return { points, x: b.x, z: b.z, first: sim.shot.first, hitId, vx: hit?.vx, vz: hit?.vz }
  }
  shoot(a, p, sx = 0, sy = 0, e = 0, skill = 0) {
    arm(this,skill)
    let b = this.cue,
      x = S(a),
      z = -C(a),
      speed = (0.14 + 6.55 * p ** 1.34) * (0.94 + 0.06 * C(e)) * (1 - 0.18 * (sx * sx + sy * sy))
    // Reduced tip friction only affects eccentric shots.
    if (this.turn === 0 || this.multiplayer) {
      const offset = H(sx, sy)
      const grip = 1 - 0.135 * (1 - this.chalk) * offset * offset
      sx *= grip
      sy *= grip
      // Keep the unrounded fraction between turns; retire the sub-1% tail.
      this.chalk *= 0.85
      if (this.chalk < 0.01) this.chalk = 0
    }
    let v = speed * C(e)
    b.vx = x * v
    b.vz = z * v
    // Rolling surface velocity. A raised cue turns eccentric impact into lateral slip.
    let roll = (sy * C(e) * 1.48 - S(e) * 1.12) * speed,
      curve = -sx * S(e) * speed * 1.74
    b.rx = x * roll - z * curve
    b.rz = z * roll + x * curve
    b.spin = sx * speed * C(e) * 1.34
    this.shot = { first: 0, pots: [], rails: new Set(), on: this.on(), time: 0, skill }
    this.hand = ''
  }
  step(untilContact = false) {
    const { r, w, l, pockets, rails, sn } = this.t,
      B = this.b,
      s = this.shot
    // A shot preview starts on a settled table and ends on the first
    // contact. Only the cue can move up to that point. All object balls
    // still participate in the narrow-phase test against the cue.
    const activeCount = untilContact ? 1 : B.length
    s.time += dt
    if(s.skill===3 && s.pulse)attract(this)
    let moving = false
    for (let i = 0; i < activeCount; i++) {
      let b = B[i]
      if (b.off) continue
      let v = H(b.vx, b.vz),
        slip = H(b.vx - b.rx, b.vz - b.rz)
      if (v + slip < 0.005) {
        b.vx = b.vz = b.rx = b.rz = 0
        if (!b.spin) continue
      }
      if (slip > 0.0001) {
        let k = min(1 / 3.5, (1.98 * dt) / slip),
          jx = (b.rx - b.vx) * k,
          jz = (b.rz - b.vz) * k
        b.vx += jx
        b.vz += jz
        b.rx -= 2.5 * jx
        b.rz -= 2.5 * jz
      } else if (v) {
        let k = max(0, 1 - ((sn ? 0.145 : 0.185) * dt) / v)
        b.rx = b.vx *= k
        b.rz = b.vz *= k
      }
      b.spin = Math.sign(b.spin) * max(0, A(b.spin) - dt * 0.73)
      if (!v && !slip) continue
      moving = true
      b.x += b.vx * dt
      b.z += b.vz * dt
      if (b.visual) b.visual(b, dt)
      if (A(b.x) < w - 0.13 && A(b.z) < l - 0.13) continue
      if (
        A(b.x) > w + 0.045 ||
        A(b.z) > l + 0.045 ||
        pockets.some((p) => (p.x - b.x) ** 2 + (p.z - b.z) ** 2 < p.R * p.R)
      ) {
        b.off = true
        s.pots.push(b.n)
        this.sound?.('pot', v, b.x)
        continue
      }
      for (let q of rails) {
        let t = clamp(((b.x - q.x) * q.dx + (b.z - q.z) * q.dz) / q.d2, 0, 1)
        let x = b.x - q.x - t * q.dx,
          z = b.z - q.z - t * q.dz,
          d = x * x + z * z
        if (d >= r * r) continue
        d = sqrt(d) || 1e-8
        x /= d
        z /= d
        b.x += x * (r - d)
        b.z += z * (r - d)
        let vn = b.vx * x + b.vz * z
        if (vn < 0) {
          let f = clamp((b.spin + b.vz * x - b.vx * z) * 0.22, vn * 0.25, -vn * 0.25)
          b.vx -= 1.78 * vn * x - f * z
          b.vz -= 1.78 * vn * z + f * x
          b.spin -= 2.5 * f
          b.rx -= 0.48 * vn * x
          b.rz -= 0.48 * vn * z
          if (s.first) s.rails.add(b.id)
          this.sound?.('rail', -vn, b.x)
        }
      }
    }
    for (let i = 0; i < activeCount; i++) {
      let b = B[i]
      if (b.off) continue
      for (let j = i + 1; j < B.length; j++) {
        let c = B[j]
        if (c.off) continue
        let x = c.x - b.x,
          z = c.z - b.z,
          d = x * x + z * z
        if (d >= 4 * r * r) continue
        d = sqrt(d) || 1e-8
        x /= d
        z /= d
        let h = (2 * r - d) * 0.5
        c.x += h * x
        c.z += h * z
        b.x -= h * x
        b.z -= h * z
        let vn = (b.vx - c.vx) * x + (b.vz - c.vz) * z
        if (vn <= 0) continue
        const first=!i && !s.first
        const vx=b.vx,vz=b.vz
        if (first) {
          s.first = c.n
          s.hitId = c.id
        }
        let f = clamp(
          ((b.vz - c.vz) * x - (b.vx - c.vx) * z - b.spin - c.spin) * 0.11,
          -0.035 * vn,
          0.035 * vn,
        )
        let jx = 0.976 * vn * x - f * z,
          jz = 0.976 * vn * z + f * x
        c.vx += jx
        c.vz += jz
        b.vx -= jx
        b.vz -= jz
        b.spin += 2.5 * f
        c.spin += 2.5 * f
        if(first && s.skill)trigger(this,b,c,vn,vx,vz)
        this.sound?.('hit', vn, b.x)
      }
    }
    return moving && s.time < 22
  }
  settle() {
    for (let b of this.b) b.vx = b.vz = b.rx = b.rz = b.spin = 0
    let { first, pots, rails, on } = this.shot,
      me = this.turn,
      other = 1 - me,
      sn = this.t.sn
    let foul = pots.includes(0)
        ? '母球落袋'
        : !first
          ? '未碰球'
          : !this.legal(first, on)
            ? '错球'
            : '',
      keep = false,
      notice = ''
    if (sn) {
      const reds = this.b.some((b) => b.n === 1 && !b.off)
      if (!foul && (pots.some((n) => n !== first) || (on !== 1 && pots.length > 1)))
        foul = '错球入袋'
      const penalty = max(4, on, first, ...pots)
      if (foul) {
        this.score[other] += penalty
        notice = foul + '  +' + penalty
      } else if (pots.length) {
        let pts = first * pots.length
        this.score[me] += pts
        this.streak += pts
        keep = true
      }
      for (let b of this.b)
        if (b.off && b.n > 1 && pots.includes(b.n) && (on < 2 || foul)) this.place(b, b.sx, b.sz)
      if (on < 2) this.target = on === 1 && keep ? 0 : reds ? 1 : 2
      else if (keep) this.target++
      if (on === 7 && (keep || foul)) {
        if (this.score[0] === this.score[1]) {
          let black = this.b[6]
          this.place(black, black.sx, black.sz)
          this.target = 7
          this.hand = 'D'
          keep = false
          notice = '决胜黑球'
        } else this.win = +(this.score[1] > this.score[0])
      }
      if (this.cue.off) this.hand = 'D'
    } else {
      if (
        !foul &&
        !pots.length &&
        (this.breaking ? [...rails].filter(Boolean).length < 4 : !rails.size)
      )
        foul = this.breaking ? '开球不足四库' : '未碰库'
      if (pots.includes(8)) {
        if (this.breaking) {
          let b = this.b.find((b) => b.n === 8)
          this.place(b, 0, -this.t.l / 2)
          notice = '黑八复位'
        } else this.win = !foul && on === 2 ? me : other
      }
      if (foul) {
        this.hand = this.breaking ? 'line' : 'all'
        notice = foul
      } else {
        if (on === -1 && !this.breaking && pots.length) {
          this.groups[me] = group(pots[0])
          this.groups[other] = 1 - this.groups[me]
        }
        keep = pots.some((n) => this.legal(n, on))
      }
      if (this.groups[0] !== null) this.score = this.groups.map((g) => 7 - this.remaining(g))
      if (this.win !== null) this.score[this.win] = 8
    }
    if (this.hand) this.place(this.cue, this.cue.sx, this.cue.sz, this.hand)
    if (!keep) {
      this.turn = other
      this.streak = 0
    }
    if(this.arcade && !foul)this.energy[me]=min(5,this.energy[me]+1)
    this.breaking = false
    this.shot = null
    return { foul, notice, keep }
  }
}
