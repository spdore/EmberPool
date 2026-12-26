import { Mesh, ivory } from './mesh.mjs'

// Eight floats and two RGBA8 attributes per object, shared by all its vertices.
export const recordSize=40
export function place(mesh,x,y,z,shape,width,height,depth,bevel,m) {
  mesh.records ??= []
  mesh.records.push([x,y,z,shape,width,height,depth,bevel,m])
}
export function attributes(rows) {
  const bytes=new Uint8Array(rows.length*recordSize)
  const floats=new Float32Array(bytes.buffer)
  for(let i=0;i<rows.length;i++) {
    for(let j=0;j<8;j++)floats[10*i+j]=rows[i][j]
    bytes.set(rows[i][8],recordSize*i+32)
  }
  return bytes
}

export function furniture() {
  const models = new Map()
  function model(key,make) {
    if(!models.has(key)) {
      const mesh=new Mesh()
      make(mesh)
      models.set(key,mesh)
    }
    return models.get(key)
  }
  function box(m,x,y,z,w,h,d,r=0,n=1){
    const steps=r?n:0
    const mesh=model('box'+steps,o=>o.box(ivory,0,0,0,2,2,2,steps?.5:0,steps))
    place(mesh,x,y,z,1,w*.5,h*.5,d*.5,Math.min(r,w*.5,h*.5,d*.5),m)
  }
  function cylinder(m,x,y,z,r,h,t=r,n=32) {
    const mesh=model('post'+n,o=>o.cylinder(ivory,0,0,0,1,1,1,n))
    place(mesh,x,y,z,2,r,h,t,0,m)
  }
  function turn(m,x,y,z,path,n){
    const key=n+JSON.stringify(path)
    const mesh=model(key,o=>o.turn(ivory,0,0,0,path,n))
    place(mesh,x,y,z,0,1,1,1,0,m)
  }
  function ring(m,x,y,z,r,t,n,s) {
    const mesh=model('ring'+n+'x'+s,o=>o.ring(ivory,0,0,0,1,.25,n,s))
    place(mesh,x,y,z,3,r,t,0,0,m)
  }
  return { box, cylinder, turn, ring, models }
}

export const placementShader = `
  layout(location=5) in vec4 base;
  layout(location=6) in vec4 size;
  layout(location=7) in vec4 ink;
  layout(location=8) in vec4 finish;
  vec3 instance(vec3 p, inout vec3 n) {
    if(base.w==1.) p=sign(p)*(size.xyz-size.w)+size.w*n;
    else if(base.w==2.) {
      p.xz*=mix(size.x,size.z,p.y);
      p.y*=size.y;
      if(abs(n.y)<.5)n=normalize(vec3(n.x,(size.x-size.z)/size.y,n.z));
    } else if(base.w==3.)p=size.x*(p-.25*n)+size.y*n;
    return base.xyz+p;
  }
`
