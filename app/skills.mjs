// Durations are measured in shots by the owner, except for the pocket pull
// whose lifetime advances in the same fixed 360 Hz steps as collisions.
export const cards = [
  null,
  {name:'裂阵',cost:3,rest:2,color:'#ffb352',tip:'撞开首个合法目标周围的彩球，黑八不受冲击'},
  {name:'定星',cost:2,rest:2,color:'#9acdfa',tip:'首次合法碰撞后立刻停住母球，仍会被其他球撞动'},
  {name:'引潮',cost:2,rest:1,color:'#63e5ca',tip:'首个合法目标靠近袋口时获得牵引，持续 1.8 秒'},
  {name:'回锋',cost:1,rest:1,color:'#f49090',tip:'首碰合法目标后母球沿入射方向回拉'},
]
export function available(g,id) {
  return id===0 || !!(g.arcade && Number.isInteger(id) && id>0 && id<cards.length &&
    !g.cool[g.turn][id] && g.energy[g.turn]>=cards[id].cost)
}
export function arm(g,id){
  if(!available(g,id))throw RangeError('当前不能使用这项绝技')
  if(!g.arcade)return
  const cd=g.cool[g.turn]
  for(let i=1;i<cards.length;i++)if(cd[i])cd[i]--
  if(!id)return
  g.energy[g.turn]-=cards[id].cost
  cd[id]=cards[id].rest
}
export function trigger(g,b,c,speed,vx,vz) {
  const shot=g.shot
  if(!shot.skill || !g.legal(c.n,shot.on))return
  shot.pulse={x:c.x,z:c.z,time:shot.time,id:c.id}
  const k=Math.min(speed,4)
  if(shot.skill===1){
    for(const d of g.b){
      if(d.off || !d.n || d===c || d.n===8)continue
      const x=d.x-c.x,z=d.z-c.z,dist=Math.sqrt(x*x+z*z)
      if(dist>=.34 || dist<1e-7)continue
      const gain=(.32+.34*k)*(1-dist/.34)/dist
      d.vx+=gain*x
      d.vz+=gain*z
    }
  }else if(shot.skill===2){
    b.vx=b.vz=b.rx=b.rz=b.spin=0
  }else if(shot.skill===4){
    const d=Math.sqrt(vx*vx+vz*vz)||1
    b.vx=b.rx=-vx*(.24+.28*k)/d
    b.vz=b.rz=-vz*(.24+.28*k)/d
    b.spin*=.18
  }
  g.sound?.('skill',1,c.x,shot.skill)
}
export function attract(g) {
  const s=g.shot,hit=s.pulse,b=g.b[hit.id]
  if(b.off || s.time-hit.time>1.8)return
  for(const p of g.t.pockets){
    const x=p.x-b.x,z=p.z-b.z,d2=x*x+z*z
    if(d2>=.235*.235 || d2<1e-12)continue
    const d=Math.sqrt(d2),gain=5.8*(1-d/.235)/(360*d)
    b.vx+=gain*x
    b.vz+=gain*z
    b.rx+=gain*x
    b.rz+=gain*z
    break
  }
}
export function strategy(g) {
  if(!g.arcade)return 0
  for(const k of g.breaking?[1,2,4]:[3,2,4,1])if(available(g,k))return k
  return 0
}
