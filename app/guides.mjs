import { trace } from './ai.mjs'
import { Game } from './game.mjs'

const {sin,cos,hypot,min,PI,abs}=Math
// Each record describes one oriented strip on the table. Colour is a palette index.
function line(list,x,z,u,v,h,width,alpha,tint=0) {
  if(abs(u-x)+abs(v-z)<1e-8)return
  list.push(x,z,u,v,h,width,alpha,tint)
}
function circle(list,x,z,r,h,width,alpha,tint,arc=2*PI){
  let u=x+r,v=z
  for(let i=1;i<=128;i++){
    const a=i*arc/128,p=x+r*cos(a),q=z+r*sin(a)
    line(list,u,v,p,q,h,width,alpha,tint)
    u=p
    v=q
  }
}
export function guides(g,a,hand='',s={}){
  const b=g.cue, {r,l,w,baulk}=g.t
  const main=[], top=[]
  if(hand) {
    circle(main,b.x,b.z,1.35*r,.002,.003,1,1)
    if(hand==='D'){
      circle(main,0,baulk,.29,.002,.004,.95,1,PI)
      line(main,-.292,baulk,.292,baulk,.002,.003,.95,1)
      // A negative width draws a filled half-disc.
      main.push(0,baulk,0,0,.001,-.292,.16,1)
    }
    if(hand==='line')line(main,-w,baulk,w,baulk,.002,.003,.95,1)
    return {main,top}
  }
  if(!g.chalk || s.guide===false)return {main,top}
  const reach=l*g.chalk
  let hit,dx,dz
  if(s.elev>0){
    const path=g.preview(a,s.power,s.side,s.high,s.elev)
    let travel=0
    for(let i=1;i<path.points.length;i++){
      const [x,z]=path.points[i-1],[u,v]=path.points[i]
      const d=hypot(u-x,v-z)
      if(d>0 && travel<reach+r) {
        const t=min(1,(reach+r-travel)/d)
        line(main,x,z,x+(u-x)*t,z+(v-z)*t,r,.003,.84)
      }
      travel+=d
    }
    if(path.hitId && travel<=reach+1e-9) {
      hit=g.b[path.hitId]
      const len=hypot(path.vx,path.vz)||1
      dx=path.vx/len
      dz=path.vz/len
    }
  }else{
    const p=trace(g,a)
    const d=r+min(p.dist,reach), x=sin(a), z=-cos(a)
    line(main,b.x+r*x,b.z+r*z,b.x+d*x,b.z+d*z,r,.003,.84)
    if(p.hit && p.dist<=reach+1e-9) {
      hit=p.hit
      dx=(hit.x-p.x)/(2*r)
      dz=(hit.z-p.z)/(2*r)
    }
  }
  if(hit) {
    const end=min(5*r,dx?(w-Math.sign(dx)*hit.x)/abs(dx):Infinity,dz?(l-Math.sign(dz)*hit.z)/abs(dz):Infinity)
    if(end>r)line(top,hit.x+r*dx,hit.z+r*dz,hit.x+end*dx,hit.z+end*dz,r,.0036,.95,g.legal(hit.n)?1:3)
  }
  return {main,top}
}

// A full solo practice forecast runs in a worker and never touches live balls.
export function forecast(snapshot,args){
  const g=Object.assign(Object.create(Game.prototype),snapshot)
  const last=g.b.map(b=>[b.x,b.z])
  const list=[]
  g.shoot(...args)
  let running=true
  for(let i=0;running;i++) {
    running=g.step()
    if(i%6 && running)continue
    for(const b of g.b) {
      const v=last[b.id]
      if(v[0]===b.x && v[1]===b.z)continue
      line(list,v[0],v[1],b.x,b.z,g.t.r,.0017,.80,b.id===0?0:b.id===g.shot.hitId?1:2)
      v[0]=b.x
      v[1]=b.z
    }
  }
  return new Float32Array(list)
}
