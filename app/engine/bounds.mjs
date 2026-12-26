// One enclosing sphere per instance, derived from the same parameters the
// vertex shader uses. No screen-size threshold. A visible tip keeps the mesh.
export function bounds(mesh,bottles=false){
  const raw=mesh.pos, rows=mesh.records
  const blocks=Math.ceil(rows.length/8)
  const v=new Float32Array(blocks*32)
  let lo=Infinity,hi=-Infinity,radius=0
  for(let i=0;i<mesh.count;i++){
    lo=Math.min(lo,raw[9*i+1])
    hi=Math.max(hi,raw[9*i+1])
  }
  const centre=.5*(lo+hi)
  for(let i=0;i<mesh.count;i++)radius=Math.max(radius,
    Math.hypot(raw[9*i],raw[9*i+1]-centre,raw[9*i+2]))
  for(let i=0;i<rows.length;i++){
    const [x,y,z,kind,a,b,c]=rows[i]
    let r,dy=0
    if(bottles||kind===2){
      dy=.5*b
      r=Math.hypot(dy,Math.max(a,bottles?.018:c))
    }else if(kind===1)r=Math.hypot(a,b,c)
    else if(kind===3)r=a+b
    else {r=radius;dy=centre}
    const j=(i>>3)*32+(i&7)
    v[j]=x
    v[j+8]=y+dy
    v[j+16]=z
    v[j+24]=r+.001
  }
  return v
}
