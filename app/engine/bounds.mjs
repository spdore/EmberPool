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

// Same clip inequalities as gpu.mjs, including the off-centre lens and
// orthographic map. Normalise once so every sphere uses its world radius.
export function frustum(view,planes) {
  const ortho=view[3]
  for(let i=0;i<6;i++){
    const axis=4+4*(i>>1), sign=i&1?-1:1
    const k=sign*view[16+(i>>1)]
    const shift=i<4?1+sign*view[axis+3]:1
    const forward=(1-ortho)*shift
    const x=k*view[axis]+forward*view[12]
    const y=k*view[axis+1]+forward*view[13]
    const z=k*view[axis+2]+forward*view[14]
    const w=ortho*shift+(i<4?0:sign*view[19])
    const inv=1/Math.hypot(x,y,z)
    planes[4*i]=x*inv
    planes[4*i+1]=y*inv
    planes[4*i+2]=z*inv
    planes[4*i+3]=(w-x*view[0]-y*view[1]-z*view[2])*inv
  }
}

// Keep the original ordering (in particular for blended glass). Only
// repack when the visible set changes, not for every small turn of the cue.
export function visibleSet(mesh,bottles=false) {
  const spheres=bounds(mesh,bottles)
  const indices=new Uint16Array(mesh.records.length)
  const set={indices,count:0,update}
  function update(planes){
    let n=0,changed=false
    next: for(let i=0;i<indices.length;i++){
      const j=(i>>3)*32+(i&7)
      const x=spheres[j],y=spheres[j+8],z=spheres[j+16],r=spheres[j+24]
      for(let p=0;p<24;p+=4){
        if(x*planes[p]+y*planes[p+1]+z*planes[p+2]+planes[p+3] < -r)continue next
      }
      if(indices[n]!==i)changed=true
      indices[n++]=i
    }
    changed ||= n!==set.count
    set.count=n
    return changed
  }
  return set
}
