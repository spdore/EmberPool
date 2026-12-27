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
  // The fragment multiplies by two fades in [0,1] before this cut.
  return data[31]>=Math.fround(.002)
}

// In camera coordinates a ball defines four planes around the part of
// the shaft which can fade. Test the whole segment against each plane.
// The .018 m swept radius covers both the 16 mm butt and roundoff.
function outside(a,b,az,bz,x,z,r){
  const lo=x-r,hi=x+r,p=a*z,q=b*z
  const low=.018*(z+abs(lo)),high=.018*(z+abs(hi))
  return (p<lo*az-low && q<lo*bz-low) || (p>hi*az+high && q>hi*bz+high)
}
export function cueOccluders(d){
  const x=d[24]-d[0], y=d[25]-d[1], z=d[26]-d[2]
  const u=d[28]-d[0], v=d[29]-d[1], w=d[30]-d[2]
  let ax=x*d[4]+y*d[5]+z*d[6],bx=u*d[4]+v*d[5]+w*d[6]
  let ay=x*d[8]+y*d[9]+z*d[10],by=u*d[8]+v*d[9]+w*d[10]
  let az=x*d[12]+y*d[13]+z*d[14],bz=u*d[12]+v*d[13]+w*d[14]
  if(max(az,bz)<.172)return -1
  const near=max(.189,min(az,bz)-.018),r=1.48*d[22]+.0001
  if(d[3])az=bz=1
  else if(az<.171){
    const k=(.171-az)/(bz-az)
    ax+=(bx-ax)*k;ay+=(by-ay)*k;az=.171
  }else if(bz<.171){
    const k=(.171-bz)/(az-bz)
    bx+=(ax-bx)*k;by+=(ay-by)*k;bz=.171
  }
  let mask=0
  for(let i=40,bit=1,end=i+4*d[32];i<end;i+=4,bit<<=1){
    if(d[i+3]<=0)continue
    const a=d[i]-d[0],b=d[i+1]-d[1],c=d[i+2]-d[2]
    const depth=a*d[12]+b*d[13]+c*d[14]
    if(depth<near)continue
    const k=d[3]?1:depth
    if(!outside(ax,bx,az,bz,a*d[4]+b*d[5]+c*d[6],k,r) &&
       !outside(ay,by,az,bz,a*d[8]+b*d[9]+c*d[10],k,r))mask|=bit
  }
  return mask
}
