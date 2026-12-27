import { mapSpan, sightPitch, zoomLimits } from '../aim.mjs'
import { clamp } from '../game.mjs'
import { cross, norm } from './mesh.mjs'

const { sin,cos,atan2,abs,sqrt,min,max,PI }=Math
const near=.012, far=24
const maxAimTan=.56 // 58.5° vertical at the widest, even against a wall
const blend=(a,b,t)=>a+(b-a)*t
const angleDiff=(a,b)=>atan2(sin(b-a),cos(b-a))
export function smooth(a,b,x){
  const t=clamp((x-a)/(b-a),0,1)
  return t*t*(3-2*t)
}
function axis(x,y,z) {
  return {x,y,z}
}

export function projection(eye,forward,up,span,aspect,ortho=false,shift=0) {
  const front=norm(...forward), right=norm(...cross(front,up)), vertical=cross(right,front)
  const sx=1/(span*aspect), sy=1/span
  return {eye,right,up:vertical,front,sx,sy,shift,ortho}
}
export function writeCamera(data,c) {
  data.set(c.eye,0)
  data[3]=+c.ortho
  data.set(c.right,4)
  data[7]=0
  data.set(c.up,8)
  data[11]=c.shift
  data.set(c.front,12)
  data[15]=0
  data[16]=c.sx
  data[17]=c.sy
  data[18]=(c.ortho?2:far+near)/(far-near)
  data[19]=-(c.ortho?far+near:2*far*near)/(far-near)
}
export function cameraPoint(c,x,y,z) {
  x-=c.eye[0]
  y-=c.eye[1]
  z-=c.eye[2]
  const dot=(v)=>x*v[0]+y*v[1]+z*v[2]
  return axis(dot(c.right),dot(c.up),dot(c.front))
}
export function project(c,view,x,z,y=0) {
  const p=cameraPoint(c,x,y,z)
  const w=c.ortho?1:p.z
  return [(1+p.x*c.sx/w)*view.width*.5,(1-c.shift-p.y*c.sy/w)*view.height*.5,p.z]
}
function ray(c,view,x,y) {
  const dx=(2*x/view.width-1)/c.sx, dy=(1-2*y/view.height-c.shift)/c.sy
  const origin=c.eye.slice(), direction=c.front.slice()
  for(let j=0;j<3;j++) {
    const offset=dx*c.right[j]+dy*c.up[j]
    if(c.ortho)origin[j]+=offset
    else direction[j]+=offset
  }
  return {origin,direction:norm(...direction)}
}
function intersect({origin,direction},height) {
  if(abs(direction[1])<1e-9)return null
  const t=(height-origin[1])/direction[1]
  return t>0?axis(origin[0]+t*direction[0],height,origin[2]+t*direction[2]):null
}
export function onTable(c,view,x,y,height=0){
  return intersect(ray(c,view,x,y),height)
}
export function pick(c,view,g,x,y) {
  const sight=ray(c,view,x,y)
  const {origin:o,direction:d}=sight
  const {w,l,r,pockets}=g.t
  let hit=null, nearest=Infinity
  for(const b of g.b) {
    if(b.off)continue
    const u=b.x-o[0], v=r-o[1], t=b.z-o[2]
    const a=u*d[0]+v*d[1]+t*d[2]
    const delta=r*r-(u*u+v*v+t*t-a*a)
    if (delta<0 || a<near)continue
    const depth=a-sqrt(delta)
    if(depth<nearest){
      hit=b
      nearest=depth
    }
  }
  if(hit)return hit===g.cue?null:{x:hit.x,z:hit.z}
  const p=intersect(sight,0)
  if(!p || Math.hypot(p.x-g.cue.x,p.z-g.cue.z)<r)return null
  if(abs(p.x)<=w && abs(p.z)<=l)return p
  return pockets.find(q=>Math.hypot(q.x-p.x,q.z-p.z)<q.R)||null
}

// Lift smoothly over a second ball behind white as well as the cushion.
function clearance(g,yaw,pitch) {
  const {r}=g.t
  let result=sightPitch(g.t,g.cue,yaw,pitch)
  const a=sin(yaw),b=cos(yaw)
  for(const obj of g.b) {
    if(obj.off || !obj.n)continue
    const dx=obj.x-g.cue.x,dz=obj.z-g.cue.z
    const d=dz*b-dx*a
    if(d<=0)continue
    const side=(dx*b+dz*a)/(2*r)
    if(abs(side)>=1)continue
    const elevation=Math.asin(min(.965,1.96*r*sqrt(1-side*side)/d))
    result=max(result,elevation)
  }
  return result
}
function eyeLimit(x,y,z,a,pitch,overview=0) {
  const dx=-sin(a),dz=cos(a),h=cos(pitch)
  // Steep shots can rise above the open set instead of widening the lens.
  const height=blend(2.68,4.65,smooth(.63,1.12,pitch))
  let limit=(height-y)/max(.001,sin(pitch))
  // The centred spectator camera clears the stools and booth lamps.
  // Allow the extra travel gradually on the transition to that view.
  const side=3.08+.57*overview
  if(abs(dx)>.0001)limit=min(limit,((dx>0?side:-side)-x)/(h*dx))
  if(abs(dz)>.0001)limit=min(limit,((dz>0?4.27:-2.63-.67*overview)-z)/(h*dz))
  return limit
}
function shootPose(g,s) {
  const {r,l,w}=g.t, {x,z}=g.cue
  // Keep small changes to the stroke independent of the sight line, as
  // in the native camera. Orbit and zoom remain live in either mode.
  const locked=s.lockAim && (s.phase==='aim'||s.phase==='strike') && g.turn===(s.seat??0)
  if(!locked || s.anchorYaw==null || abs(angleDiff(s.anchorYaw,s.aim))>.265)s.anchorYaw=s.aim
  const yaw=s.anchorYaw+s.orbit
  const pitch=clearance(g,yaw,s.pitch)
  const dx=sin(yaw), dz=-cos(yaw)
  const length=min((w-Math.sign(dx)*x)/max(.00001,abs(dx)),(l-Math.sign(dz)*z)/max(.00001,abs(dz)))
  const base=1.22*l
  const lift=smooth(.52,1.24,pitch)
  const shift=-.37-.018*lift
  const scale=.389+.098*lift
  const fit=length*(sin(pitch)/((.68-shift)*scale)-cos(pitch))
  // Compress the travel before hitting the room boundary. Clamping the
  // field of view alone would leave a dead zone at the end of the wheel.
  const limit=eyeLimit(x,r,z,yaw,pitch)
  const unit=max(base,fit)/1.22
  const closest=unit*zoomLimits.near
  const furthest=min(max(l*zoomLimits.far,fit),limit*maxAimTan/scale)
  const t=(s.zoom-zoomLimits.near)/(zoomLimits.far-zoomLimits.near)
  const ideal=blend(closest,furthest,clamp(t,0,1))
  const dist=clamp(ideal,.34,limit)
  const tan=scale*ideal/dist
  return {x,y:r,z,yaw,pitch,dist,tan,shift}
}
function watchPose(g,s,aspect) {
  const {w,l}=g.t
  const yaw=s.watchYaw??0, pitch=s.watchPitch??1.03
  const dist=min(2.86*l,eyeLimit(0,0,0,yaw,pitch,1))
  const sa=sin(yaw),ca=cos(yaw),sp=sin(pitch),cp=cos(pitch)
  let tan=.16, bottom=Infinity, top=-Infinity
  for(const x of [w+.16,-w-.16])for(const z of [l+.16,-l-.16]) {
    const along=sa*x-ca*z, across=ca*x+sa*z
    const depth=dist+cp*along-.054*sp
    const up=sp*along+.054*cp
    tan=max(tan,abs(across)/(.9*aspect*depth))
    bottom=min(bottom,up/depth)
    top=max(top,up/depth)
  }
  // Centre the projected rails. Fitting the longer half symmetrically used
  // to waste much of the frame above the far rail on the snooker table.
  tan=max(tan,(top-bottom)/1.61)
  const shift=-.055-(top+bottom)*.5/tan
  return {x:0,y:0,z:0,yaw,pitch,dist,tan:tan/max(zoomLimits.overview,s.overviewZoom),shift}
}
const fields=['x','y','z','pitch','dist','tan','shift']
export function rig() {
  let pose, previous
  return function update(g,s,dt,aspect) {
    const phase=s.phase
    if(phase==='menu') {
      pose=null
      const x=-.252-.064*sin(s.time*.12)
      return projection([x,.166,-.082],[-.175-x,-.14,-.684],[0,1,0],Math.tan(17*PI/180),aspect)
    }
    if(s.top || phase==='hand') {
      pose=null
      s.snap=false
      return projection([s.mapX,2.65,s.mapZ],[0,-1,0],[-1,0,0],mapSpan(g.t,aspect,s.mapZoom),aspect,true)
    }
    const watch=g.turn!==(s.seat??0)||['wait','end','roll','cpu'].includes(phase)
    const frozen=phase==='roll' && g.turn===(s.seat??0) && s.holdView && s.strokePose
    let target
    if(frozen) {
      const zoom=max(zoomLimits.overview,s.overviewZoom)
      target={...s.strokePose,tan:min(maxAimTan,s.strokePose.tan/zoom)}
    }else if(watch)target=watchPose(g,s,aspect)
    else target=shootPose(g,s)
    if(phase==='strike')s.strokePose=target
    if(!pose || s.snap)pose={...target}
    else {
      const blendSpeed=watch?6.6:(previous==='roll'?9:22)
      const factor=1-Math.exp(-dt*blendSpeed)
      // Interpolate a pivot and polar coordinates. Chords through the
      // pivot would make the camera pass through the table on a half turn.
      // Let the view become exactly stationary once the remaining motion
      // is subpixel. Otherwise the background cache keeps missing.
      const delta=angleDiff(pose.yaw,target.yaw)
      pose.yaw=abs(delta)<1e-6?target.yaw:pose.yaw+delta*factor
      for(const k of fields)pose[k]=abs(target[k]-pose[k])<1e-6?target[k]:blend(pose[k],target[k],factor)
      if(!watch)pose.pitch=max(pose.pitch,clearance(g,pose.yaw,s.pitch)-.002)
    }
    previous=phase
    s.snap=false
    const {x,y,z,yaw,pitch,tan,shift}=pose
    const front=[sin(yaw)*cos(pitch),-sin(pitch),-cos(yaw)*cos(pitch)]
    const d=min(pose.dist,eyeLimit(x,y,z,yaw,pitch,clamp(1-y/g.t.r,0,1)))
    const eye=[x-d*front[0],y-d*front[1],z-d*front[2]]
    // An orbit can cross a closer wall between two valid poses.
    return projection(eye,front,[0,1,0],min(tan*pose.dist/d,max(maxAimTan,tan)),aspect,false,shift)
  }
}
