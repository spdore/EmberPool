// Conservative world bounds in blocks of eight. Each plane only needs the
// farthest corner along its inward normal. A grazing hit keeps the full mesh.
// Columns are x+, x-, y+, y-, z+, z- in the same order as the native ABI.
export function bounds(mesh,bottles=false){
  const raw=mesh.pos, rows=mesh.records
  const blocks=Math.ceil(rows.length/8)
  const v=new Float32Array(blocks*48)
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<mesh.count;i++)for(let a=0;a<3;a++){
    lo[a]=Math.min(lo[a],raw[9*i+a])
    hi[a]=Math.max(hi[a],raw[9*i+a])
  }
  for(let i=0;i<rows.length;i++){
    const [x,y,z,kind,a,b,c]=rows[i]
    let x0=lo[0],x1=hi[0],y0=lo[1],y1=hi[1],z0=lo[2],z1=hi[2]
    if(bottles||kind===2){
      x1=z1=Math.max(a,bottles?.018:c)
      x0=z0=-x1
      y0=0;y1=b
    }else if(kind===1){
      x0=-a;x1=a;y0=-b;y1=b;z0=-c;z1=c
    }else if(kind===3){
      x1=z1=a+b;x0=z0=-x1;y0=-b;y1=b
    }
    const j=(i>>3)*48+(i&7)
    v[j]=x+x1+.001
    v[j+8]=x+x0-.001
    v[j+16]=y+y1+.001
    v[j+24]=y+y0-.001
    v[j+32]=z+z1+.001
    v[j+40]=z+z0-.001
  }
  return v
}

// Same clip inequalities as gpu.mjs, including the off-centre lens and
// orthographic map. Preselect three columns for each of the six planes.
export function frustum(view,planes) {
  const columns=planes.columns??=new Uint8Array(24)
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
    columns[4*i]=x<0?8:0
    columns[4*i+1]=y<0?24:16
    columns[4*i+2]=z<0?40:32
  }
}

// Keep the original ordering (in particular for blended glass). Only
// repack when the visible set changes, not for every small turn of the cue.
export function visibleSet(mesh,bottles=false) {
  const boxes=bounds(mesh,bottles)
  const indices=new Uint16Array(mesh.records.length)
  const set={indices,count:0,update}
  function update(planes){
    const col=planes.columns
    let n=0,changed=false
    next: for(let i=0;i<indices.length;i++){
      const j=(i>>3)*48+(i&7)
      for(let p=0;p<24;p+=4){
        const d=boxes[j+col[p]]*planes[p]+boxes[j+col[p+1]]*planes[p+1]+
          boxes[j+col[p+2]]*planes[p+2]+planes[p+3]
        if(d<0)continue next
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
