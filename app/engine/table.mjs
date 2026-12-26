import { Mesh, norm, finish, art, brass, ivory, black, oak, hide } from './mesh.mjs'

const { PI, sin, cos, atan2, min, max, abs, hypot }=Math
const leather=hide(0x503325,4,.49)
const wood=oak(0x622f1a,1.12,.23,1), end=oak(0x622f1a,1.12,.23)
const base=oak(0x351d15,.83,.34)
const rubber=finish(0x100e0d,.92), well=finish(0x040305,1,0,17)
const thread=finish(0xceaa72,.58)

// Keep the full circular profile, but confine its fan to the pocket.
// Extending every thin triangle to the table centre wastes fragment quads.
function cut(mesh,m,p,x0,x1,z0,z1,half) {
  const vertex=(x,z)=>mesh.vertex(m,x,0,z,0,1,0)
  const corners=[vertex(x1,z1),vertex(x0,z1),vertex(x0,z0),vertex(x1,z0)]
  const r=p.R+.009, quarter=48, steps=(half?2:4)*quarter
  const first=vertex(p.x+r,p.z)
  let prev=first
  for(let i=0;i<steps;i++){
    const k=Math.floor(i/quarter)
    if(i%quarter===0)mesh.tri(corners[k],corners[(k+3)%4],prev)
    const a=(i+1)*PI/(2*quarter)
    const next=i+1===4*quarter?first:vertex(p.x+cos(a)*r,p.z+sin(a)*r)
    mesh.tri(corners[k],prev,next)
    prev=next
  }
  if(half)mesh.tri(corners[2],corners[1],prev)
}

function cushion(mesh,m,[a,b,c,d],r) {
  const h=r*1.8
  const path=[
    [.016,.002],[.004,r*.84],[.0009,r*1.02],[0,r*1.13],
    [.0012,r*1.27],[.004,r*1.39],[.011,r*1.51],[.024,h*.937],
    [.048,h],[.056,h],[.056,.001],[.016,.002]
  ]
  const vertex=(p,q,[u,y])=>[p[0]+(q[0]-p[0])*u/.056,y,p[1]+(q[1]-p[1])*u/.056]
  const rows=[]
  for(let i=0;i<path.length;i++){
    const p=path[max(0,i-1)], q=path[min(path.length-1,i+1)]
    const rise=q[1]-p[1], slope=q[0]-p[0]
    rows.push([vertex(a,d,path[i]),vertex(b,c,path[i]),
      norm(a[0]===b[0]?-rise:0,slope,a[1]===b[1]?-rise:0)])
  }
  mesh.strip(m,rows)
  for(let side=0;side<2;side++) {
    const [u,v]=side?[b,c]:[a,d], sign=(side?1:-1)*(a[0]===b[0]?1:-1)
    const n=norm((u[1]-v[1])*sign,0,(v[0]-u[0])*sign)
    const k=mesh.count
    for(const row of rows) mesh.vertex(m,...row[side],...n)
    for(let i=1;i+2<rows.length;i++) mesh.tri(k,k+i,k+i+1)
  }
}

// Sweep a rounded leather binding along the pocket entrance.
function collar(mesh,m,x,z,inner,outer,start,end,steps,y=.052) {
  const profile=[
    [inner,-.009,-1,0],[inner,y-.003,-1,0],[inner+.0009,y-.0009,-.70710678,.70710678],
    [inner+.003,y,0,1],[outer-.003,y,0,1],[outer-.0009,y-.0009,.70710678,.70710678],
    [outer,y-.003,1,0],[outer,-.014,1,0]
  ]
  for(let i=0;i<=steps;i++) {
    const a=start+(end-start)*i/steps, dx=cos(a), dz=sin(a)
    for(let j=0;j<profile.length;j++) {
      const [r,h,n,v]=profile[j], k=mesh.vertex(m,x+r*dx,h,z+r*dz,n*dx,v,n*dz)
      const size=profile.length
      if(i && j)mesh.quad(k-size-1,k-size,k,k-1)
    }
  }
}
function throat(mesh,p,corner,sn) {
  const {x,z}=p, r=p.R+.009, arc=corner?PI*2:PI
  const path=[[r-.009,-.033],[r-.006,-.024],[r-.004,-.015],[r-.002,-.006],[r,-.002],[r+.002,-.0025]]
  const steps=corner?192:96
  const centre=mesh.vertex(well,x,-.028,z,0,1,0)
  let prev
  for(let j=0;j<=steps;j++) {
    const a=j*arc/steps, dx=cos(a), dz=sin(a)
    const k=mesh.vertex(well,x+dx*r,-.028,z+dz*r,0,1,0)
    if(j)mesh.tri(centre,k,prev)
    prev=k
  }
  for(let i=1;i<path.length;i++) {
    const [a,b]=path[i-1], [c,d]=path[i]
    const rows=[]
    for(let j=0;j<=steps;j++){
      const t=j*arc/steps, dx=cos(t), dz=sin(t)
      rows.push([[x+a*dx,b,z+a*dz],[x+c*dx,d,z+c*dz],norm((b-d)*dx,c-a,(b-d)*dz)])
    }
    mesh.strip(rubber,rows)
  }
  mesh.ring(rubber,x,-.001,z,r,.0035,steps,12,0,arc)
  const angle=corner?atan2(z,x*2):0, span=corner?PI*.25:PI*.5
  const start=corner?angle-span:0, stop=angle+span
  collar(mesh,leather,x,z,r,r+.02,start,stop,64)
  mesh.ring(sn?brass:base,x,.054,z,r+.012,.0014,64,8,start,stop)
  const n=corner?21:19
  for(let i=0;i<n;i++) {
    const a=start+(stop-start)*(i+.5)/n, dx=cos(a), dz=sin(a)
    const X=x+(r+.0165)*dx, Z=z+(r+.0165)*dz
    const k=mesh.count
    for(const side of [-.00175,.00175])
      for(let j=0;j<6;j++) {
        const h=j*PI/3, radius=.00048*cos(h)
        mesh.vertex(thread,X+radius*dx-side*dz,.05445+.00048*sin(h),Z+radius*dz+side*dx,dx*cos(h),sin(h),dz*cos(h))
      }
    for(let j=0;j<6;j++)mesh.quad(k+j,k+(j+1)%6,k+6+(j+1)%6,k+6+j)
  }
  for(let j=0;j<(corner?6:3);j++){
    const t=start+(stop-start)*(j+.5)/(corner?6:3)
    mesh.cylinder(brass,x+(r+.012)*cos(t),.0539,z+(r+.012)*sin(t),.0016,.0016,.0016,14)
  }
}
function pocketCap(mesh,p,corner) {
  const radius=p.R+.015, span=corner?.084:.079
  const row=(x,z,dx,dz,inner,outer)=>{
    const section=[
      [inner,-.017,-1,0],[inner,.048,-1,0],[inner+.002,.051,-.70710678,.70710678],
      [inner+.004,.052,0,1],[outer-.004,.052,0,1],[outer-.001,.051,.70710678,.70710678],
      [outer,.048,1,0],[outer,-.017,1,0]
    ]
    for(let j=0;j<section.length;j++) {
      const [r,h,n,v]=section[j], k=mesh.vertex(leather,x+r*dx,h,z+r*dz,n*dx,v,n*dz)
      if(j && k>start+section.length) mesh.quad(k-9,k-8,k,k-1)
    }
  }
  const start=mesh.count
  for(let i=0;i<=48;i++){
    const d=i*span/48
    const distance=corner?span-d:d
    const inner=max(corner?.045:.043,Math.sqrt(max(0,radius*radius-distance*distance)))
    row(p.x,p.z+(corner?-distance:distance),1,0,inner,corner?.13:.115)
  }
  if (!corner) return
  for(let i=1;i<=64;i++){
    const a=PI*i/128, dx=cos(a), dz=sin(a)
    const b=(dx+dz)*.046
    const outer=abs(dx-dz)>.59?.13/max(dx,dz):b+Math.sqrt(.084**2-2*.046**2+b*b)
    row(p.x,p.z,dx,dz,radius,outer)
  }
  for(let i=1;i<=48;i++){
    const d=i*span/48
    row(p.x-d,p.z,0,1,max(.045,Math.sqrt(max(0,radius*radius-d*d))),.13)
  }
}
function diamond(mesh,x,z) {
  const k=mesh.count
  for(const [u,v] of [[0,.008],[.011,0],[0,-.008],[-.011,0]])
    mesh.vertex(ivory,x+u,.05296,z+v,0,1,0)
  mesh.quad(k,k+1,k+2,k+3)
}

export function buildTable(t) {
  const {w,l,r,gap,side,sn}=t
  const bed=new Mesh(768), rails=new Mesh(256), frame=new Mesh(8192), signs=new Mesh()
  const shades=[]
  const cloth=finish(sn?0x217149:0x0e605b,.94,0,5,1.31)
  const band=finish(sn?0x226942:0x105f57,.91,0,5,1.32)
  const middle=t.pockets.find(p=>p.x>0 && !p.z)
  const corner=t.pockets.find(p=>p.x>0 && p.z>0)
  const inner=w-.08, mid=.09, far=l-.08, outer=w+.101, endZ=l+.101
  for(const [x0,x1,z0,z1] of [[0,inner,0,mid],[0,inner,mid,far],
    [0,inner,far,endZ],[inner,outer,mid,far]]){
    const k=bed.count
    for(const [x,z] of [[x0,z0],[x0,z1],[x1,z1],[x1,z0]])bed.vertex(cloth,x,0,z,0,1,0)
    bed.quad(k,k+1,k+2,k+3)
  }
  cut(bed,cloth,middle,inner,outer,0,mid,true)
  cut(bed,cloth,corner,inner,outer,far,endZ,false)
  cushion(rails,band,[[w,side],[w,l-gap],[w+.056,l-gap+.041],[w+.056,side-.012]],r)
  cushion(rails,band,[[0,l],[w-gap,l],[w-gap+.041,l+.056],[0,l+.056]],r)
  frame.box(wood,w+.093,.014,l/2,.087,.077,l-.158,.006,3)
  frame.box(end,(w-.079)/2,.014,l+.093,w-.079,.077,.087,.006,3,true)
  frame.box(brass,w+.127,.0527,l/2,.002,.0005,l-.183)
  frame.box(brass,(w-.09)/2,.0527,l+.127,w-.09,.0005,.002)
  frame.box(black,w+.055,.05,l/2,.002,.005,l-.153)
  pocketCap(frame,middle,false)
  frame.box(brass,w+.095,.0528,.079,.073,.002,.002)
  pocketCap(frame,corner,true)
  throat(frame,corner,true,sn)
  throat(frame,middle,false,sn)
  if(!sn) {
    for(let j=1;j<=3;j++)diamond(frame,w+.088,j*l/4)
    diamond(frame,w/2,l+.089)
  }
  const x=w-.097, z=l-.105
  for(const [y,d,h,top,m] of [
    [-.78,.103,.045,.105,black],[-.735,.097,.043,.1,brass],[-.692,.088,.264,.125,base],
    [-.428,.132,.03,.134,brass],[-.398,.127,.104,.123,base]
  ]) frame.cylinder(m,x,y,z,d,h,top,64)
  for(const [y,h,b,m] of [[-.155,.252,.104,base],[-.285,.034,.084,black],[-.264,.004,.10,brass],[-.049,.036,.134,black]]) {
    frame.box(m,(w+b)/2,y,(l+b)/2,w+b,h,l+b)
  }
  // Text keeps its handedness. The narrow plaques face opposite seats.
  for(const side of [-1,1]) {
    signs.plane(art(5,0xf5e4c8),0,.0533,side*(l+.092),[.211*side,0,0],[0,0,-.036*side])
    for(const a of [-1,1])shades.push(x*a,-.775,z*side,.73,.73,.9,0,0)
  }
  for(const p of t.pockets) {
    const d=2.78*(p.R+.009)
    shades.push(p.x,.0007,p.z,d,d,.77,0,0)
  }
  shades.push(0,-.776,0,5.7*w,4.1*l,.96,0,0)
  return {bed,rails,frame,signs,shades}
}
