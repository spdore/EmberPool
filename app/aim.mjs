// Degrees are used only for defining controls. All simulation angles are radians.
const rad = Math.PI / 180
// Aiming uses distance, the other two lenses use magnification.
export const zoomLimits = { near: 0.275, far: 1.48, map: 0.84, overview: 0.92 }
const sensitivity = fine => fine ? 1 / 60 : 1
export const dragAngle = (pixels, fine) => pixels * rad * 0.12 * sensitivity(fine)
export const tapAngle = (direction, fine) => direction * rad * 0.15 * sensitivity(fine)
export const holdAngle = (direction, seconds, fine) => direction * seconds * rad * 32 * sensitivity(fine)

// The projected lower rim of the ball must clear a cushion behind it.
// Solve d*sin(pitch) - railHeight*cos(pitch) >= visibleRadius.
export function sightPitch(t, b, az, request) {
  const dx = -Math.sin(az),
    dz = Math.cos(az)
  const edge = Math.min(
    (t.w - Math.sign(dx) * b.x) / Math.max(1e-8, Math.abs(dx)),
    (t.l - Math.sign(dz) * b.z) / Math.max(1e-8, Math.abs(dz)),
  )
  const h = 0.058 - t.r
  const minimum =
    Math.atan2(h, Math.max(t.r, edge)) + Math.asin((0.74 * t.r) / Math.hypot(h, Math.max(t.r, edge)))
  return Math.max(request, Math.min(1.39, minimum))
}
// Keep both the cue ball and the line to the opposite cushion in frame
// when lifting over a rail. Use table geometry, not first contact, so a
// small adjustment across the edge of an object never jolts the lens.
export function railFrame(t, b, az, dist, pitch) {
  const dx = Math.sin(az),
    dz = -Math.cos(az)
  const span = Math.min(
    (t.w - Math.sign(dx) * b.x) / Math.max(1e-8, Math.abs(dx)),
    (t.l - Math.sign(dz) * b.z) / Math.max(1e-8, Math.abs(dz)),
  )
  const lift = Math.min(1, Math.max(0, (sightPitch(t, b, az, 0) - 0.26) / 0.36))
  const k = lift * lift * (3 - 2 * lift)
  const phi = Math.atan2(span * Math.sin(pitch), dist + span * Math.cos(pitch))
  const fov = Math.min(63, 47 + k * Math.max(0, phi * 105 - 45))
  const tan = Math.tan((fov * Math.PI) / 360)
  const limit = 0.16 + k * (0.46 * tan - 0.16)
  const minDist =
    span * (Math.sin(pitch) / Math.tan(Math.atan(limit) + Math.atan(0.595 * tan)) - Math.cos(pitch))
  return { fov, limit, dist: dist + k * Math.max(0, minDist - dist) }
}
// Cap the projected distance between the aim point and the cue ball. Without
// this, an elevated close-up can push the ball under the bottom instruments.
export function lookAhead(offset, pitch, dist, limit = 0.16) {
  return Math.min(offset, (dist * limit) / Math.max(0.001, Math.sin(pitch) - limit * Math.cos(pitch)))
}

// The map's long axis points left. Apply the same transform to drawing,
// picking, dragging, and a whole burst of wheel events between two frames.
export function mapSpan(t, aspect, zoom) {
  return Math.max((t.l + 0.18) / (0.88 * aspect), (t.w + 0.15) / 0.714) / zoom
}
export function mapAt(s, t, x, y, aspect) {
  const span = mapSpan(t, aspect, s.mapZoom)
  return { x: s.mapX + (y * 2 - 1) * span, z: s.mapZ + (1 - 2 * x) * span * aspect }
}
function limitMap(s, t) {
  // Allow the cursor to stay on balls against the cushion, but never lose the table.
  const factor = Math.min(1, Math.max(0, 1 - 1 / s.mapZoom) * 1.12)
  s.mapX = Math.max(-t.w * factor, Math.min(t.w * factor, s.mapX))
  s.mapZ = Math.max(-t.l * factor, Math.min(t.l * factor, s.mapZ))
}
export function panMap(s, t, dx, dy, aspect) {
  const span = mapSpan(t, aspect, s.mapZoom)
  s.mapX -= 2 * dy * span
  s.mapZ += 2 * dx * span * aspect
  limitMap(s, t)
}
export function zoomMap(s, t, scale, x, y, aspect) {
  const p = mapAt(s, t, x, y, aspect)
  s.mapZoom = Math.max(zoomLimits.map, Math.min(6, s.mapZoom * scale))
  const q = mapAt(s, t, x, y, aspect)
  s.mapX += p.x - q.x
  s.mapZ += p.z - q.z
  limitMap(s, t)
}
export function resetLens(s) {
  s.anchorYaw=s.aim
  Object.assign(s, { orbit: 0, pitch: 0.378, zoom: 1.22, mapX: 0, mapZ: 0, mapZoom: 1, overviewZoom: 1, watchPitch: 1.08, watchYaw: 0, beforeLow:null })
}
export function lowLens(s) {
  s.anchorYaw=s.aim
  if(s.beforeLow){
    const old=s.beforeLow
    s.beforeLow=null
    Object.assign(s,old)
  }else{
    s.beforeLow={zoom:s.zoom,pitch:s.pitch,orbit:s.orbit}
    Object.assign(s,{zoom:.72,pitch:.105,orbit:0})
  }
}
export function shotLens(s,mode) {
  s.holdView=mode==='stay'
  s.watchYaw=mode==='wide'?-Math.PI/2:s.aim+s.orbit
  s.watchPitch=1.08
  s.overviewZoom=1
}
export function wheelScale(delta, mode) {
  const pixels = delta * (mode === 1 ? 32 : mode === 2 ? 360 : 1)
  return Math.exp(-Math.max(-900, Math.min(900, pixels)) * 0.00136)
}
