import { Mesh, black, brass, ivory, finish, oak, hide } from './mesh.mjs'
import { smooth } from './camera.mjs'

const {sin,cos,max,min,abs,atan2,sqrt}=Math

export function buildCue(){
  const cue=new Mesh(6144)
  function shaft(m,z,h,r,t=r){
    cue.cylinder(m,0,0,z,r,h,t,96,'z')
  }
  shaft(finish(0x3185ac,.88,0,14),0,.0026,.00535,.0059)
  for(let i=0;i<4;i++)shaft(finish(i%2?0x4a3025:0x382115,.63),.0026+i*.0006,.0006,.0059)
  shaft(ivory,.005,.022,.0059,.0062)
  shaft(finish(0xf2c48a,.26,0,6,1.4),.027,.77,.0062,.011)
  shaft(black,.797,.05,.011,.0113)
  shaft(oak(0x783728,2,.18,2),.847,.254,.0113,.014)
  shaft(hide(0x211914,4,.48),1.101,.349,.014,.016)
  shaft(brass,1.45,.02,.016)
  for(const z of [.802,.813,.836,1.105,1.115,1.398,1.41])
    shaft(brass,z,.003,z<1?.01155:.01596)
  return cue
}

export function cuePose(g,s,c,data,matrix) {
  const visible=!s.waiting && ['aim','cpu','strike'].includes(s.phase) &&
    !(s.phase==='aim' && s.time-s.chalkAt<1.18)
  if(!visible) {
    data.set([0,4,0,0,0,4,0,0],24)
    return false
  }
  const {w,l,r}=g.t, b=g.cue, a=s.aim, ex=sin(a), ez=cos(a)
  const clearance=min(1.55,(w+Math.sign(ex)*b.x)/max(1e-7,abs(ex)),(l-Math.sign(ez)*b.z)/max(1e-7,abs(ez)))
  const right=s.side*r*.73, back=s.high*r*.73
  let lift=max(s.elev,atan2(.061-r-back,clearance))
  for(const p of g.b) {
    if(p===b || p.off)continue
    const x=p.x-b.x,z=p.z-b.z
    const along=-ex*x+ez*z,lateral=x*ez+z*ex-right
    if(along>0 && along<1.48 && abs(lateral)<r+.014)
      lift=max(lift,atan2(sqrt((r+.014)**2-lateral*lateral)-back,along))
  }
  const reach=sqrt(r*r-right*right-back*back)+(s.pull??.018)
  const h=sin(lift),v=cos(lift), dx=-ex*v,dy=h,dz=ez*v
  const x=b.x+ez*right+dx*reach+ex*h*back
  const y=r+v*back+dy*reach
  const z=b.z+ex*right+dz*reach-ez*h*back
  matrix.set([ez,0,ex,0, ex*h,v,-ez*h,0, dx,dy,dz,0, x,y,z,1])
  let u=c.eye[0]-b.x,t=c.eye[1]-r,q=c.eye[2]-b.z
  const inv=1/Math.hypot(u,t,q)
  u=c.ortho?0:u*inv
  t=c.ortho?1:t*inv
  q=c.ortho?0:q*inv
  const behind=-ex*u+ez*q, gap=t*v-behind*h
  const aligned=smooth(.04,.34,behind)*(1-smooth(.04,.27,abs(ez*u+ex*q)))
  const opacity=(1-aligned*(1-smooth(.025,.175,gap)))*smooth(.0008,.009,1-dx*u-dy*t-dz*q)
  const chalk=g.turn && !g.multiplayer?1:g.chalk
  data.set([x,y,z,chalk,x+dx*1.47,y+dy*1.47,z+dz*1.47,opacity],24)
  return opacity>.001
}
