// xyz (m), signed normal, UV, sRGB + roughness, finish + metal + scale + axis.
export const stride = 36
const { sin, cos, PI, min, max, abs, hypot, round } = Math
const tau = PI * 2
export const finish = (color, rough = .44, metal = 0, kind = 0, scale = 1, axis = 0) => [
  color >> 16, (color >> 8) & 255, color & 255, round(255 * rough),
  kind, round(metal * 255), round(scale * 48), axis
]
export const brass = finish(0xe5b569,.26,.84)
export const ivory = finish(0xffefcb,.21,.13)
export const black = finish(0x141312,.31,.24)
export const oak = (color, scale = 1, rough = .39, axis = 0) => finish(color,rough,0,1,scale,axis)
export const hide = (color, scale, rough) => finish(color,rough,0,2,scale)
export const plaster = (color, scale, rough) => finish(color,rough,0,3,scale)
export const lamp = (color,power) => finish(color,1,0,7,1,power)
export const art = (idx, color = 0xffffff) => finish(color,1,0,8+idx)
export const norm = (x,y,z) => {
  const d = 1 / (hypot(x,y,z) || 1)
  return [x*d,y*d,z*d]
}
export function cross([x,y,z],[a,b,c]) {
  return [y*c-z*b,z*a-x*c,x*b-y*a]
}
const circleCache = new Map()
export function circle(n) {
  if (!circleCache.has(n)) {
    const points = []
    for (let i=0;i<n;i++) points.push([cos(i*tau/n),sin(i*tau/n)])
    circleCache.set(n,points)
  }
  return circleCache.get(n)
}
export class Mesh {
  constructor(size=256) {
    this.count = 0
    this.length = 0
    this.indices = new Uint32Array(6*size)
    this.grow(size)
  }
  grow(size) {
    const v = new Uint8Array(size*stride)
    if (this.data) v.set(this.data)
    this.data = v
    this.pos = new Float32Array(v.buffer)
    this.normal = new Int16Array(v.buffer)
  }
  vertex(m,x,y,z,nx,ny,nz,u=0,v=0) {
    const i=this.count++, j=9*i
    if(j>=this.pos.length) this.grow(2*i)
    this.pos[j]=x
    this.pos[j+1]=y
    this.pos[j+2]=z
    this.normal[2*j+6]=round(nx*32767)
    this.normal[2*j+7]=round(ny*32767)
    this.normal[2*j+8]=round(nz*32767)
    this.pos[j+5]=u
    this.pos[j+6]=v
    this.data.set(m,4*j+28)
    return i
  }
  tri(a,b,c) {
    if (this.length===this.indices.length) {
      const bigger = new Uint32Array(this.length*2)
      bigger.set(this.indices)
      this.indices=bigger
    }
    const i=this.length
    this.indices[i]=a
    this.indices[i+1]=b
    this.indices[i+2]=c
    this.length+=3
  }
  quad(a,b,c,d,reverse=false) {
    if (reverse) {
      this.tri(a,d,c)
      this.tri(c,b,a)
    } else {
      this.tri(a,b,c)
      this.tri(c,d,a)
    }
  }
  plane(m,x,y,z,u,v) {
    const [nx,ny,nz] = norm(...cross(u,v))
    const k=this.count
    for (const [i,j] of [[0,0],[1,0],[1,1],[0,1]]) {
      const a=i-.5, b=j-.5
      this.vertex(m,x+a*u[0]+b*v[0],y+a*u[1]+b*v[1],z+a*u[2]+b*v[2],nx,ny,nz,i,j)
    }
    this.quad(k,k+1,k+2,k+3)
  }
  // Put subdivisions only on the bevel. Each flat face has one central quad.
  box(m,x,y,z,w,h,d,bevel=0,segments=1,openLeft=false) {
    const half=[w*.5,h*.5,d*.5]
    const r=min(bevel, ...half)*.999
    const edge=half.map(q=>q-r)
    const step = r ? 2*segments+2 : 2
    const coord = (j,axis) => {
      if(!r) return j?half[axis]:-half[axis]
      if(j<=segments) return -half[axis]+r*j/segments
      return half[axis]-r*(step-1-j)/segments
    }
    const p=[0,0,0], n=[0,0,0], c=[0,0,0]
    for (let axis=0;axis<3;axis++) {
      const a=(axis+1)%3, b=(axis+2)%3
      // A mirrored rail ends on its symmetry plane with a full section.
      // Skip the internal cap and the bevel strips around that cap.
      const i0=openLeft && r && a===0?segments:0
      const j0=openLeft && r && b===0?segments:0
      const columns=step-i0
      for (let sign of [-1,1]){
        if(openLeft && axis===0 && sign<0)continue
        p[axis]=half[axis]*sign
        for(let j=j0;j<step;j++) {
          p[b]=coord(j,b)
          for(let i=i0;i<step;i++){
            p[a]=coord(i,a)
            if (r) {
              let len=0
              for(let l=0;l<3;l++) {
                c[l]=max(-edge[l],min(edge[l],p[l]))
                n[l]=p[l]-c[l]
                len+=n[l]*n[l]
              }
              const inv=1/Math.sqrt(len)
              for(let l=0;l<3;l++) {
                n[l]*=inv
                c[l]+=n[l]*r
              }
              if(openLeft && p[0]<0)c[0]=-half[0]
            } else {
              for(let l=0;l<3;l++){
                c[l]=p[l]
                n[l]=l===axis?sign:0
              }
            }
            const u=(axis===0?-c[2]/d:c[0]/w)*sign+.5
            const v=(axis===1?-c[2]/d:c[1]/h)+.5
            const k=this.vertex(m,x+c[0],y+c[1],z+c[2],n[0],n[1],n[2],u,v)
            if(i>i0 && j>j0)this.quad(k-columns-1,k-columns,k,k-1,sign<0)
          }
        }
      }
    }
  }
  // Profile rows give axial distance and radius. A repeated point separates flat caps.
  turn(m,x,y,z,profile,sides=32,axis='y',yaw=0) {
    const arc=circle(sides)
    const a=cos(yaw), b=sin(yaw)
    const length=profile.at(-1)[0]-profile[0][0]
    const dir=axis==='y'?1:-1
    for (let j=0;j<profile.length;j++) {
      const [h,r,t]=profile[j]
      const prev=profile[max(0,j-1)], next=profile[min(profile.length-1,j+1)]
      const dy=next[0]-prev[0], dr=prev[1]-next[1]
      const inv=1/(hypot(dy,dr)||1)
      const ny=dr*inv, radial=dy*inv
      const v=t??(h-profile[0][0])/(length||1)
      for(let i=0;i<=sides;i++) {
        const [c,s]=arc[i%sides], u=c*a-s*b, w=s*a+c*b
        const k=this.count
        if(axis==='y') this.vertex(m,x+r*u,y+h,z+r*w,radial*u,ny,radial*w,i/sides,v)
        else this.vertex(m,x+r*u,y+r*w,z+h,radial*u,radial*w,ny,i/sides,v)
        if (!i || !j || (prev[0]===h && prev[1]===r)) continue
        const left=k-sides-2
        if(prev[1]) this.tri(left,dir===1?k:k-sides-1,dir===1?k-sides-1:k)
        if(r) this.tri(left,dir===1?k-1:k,dir===1?k:k-1)
      }
    }
  }
  cylinder(m,x,y,z,r,h,top=r,n=32,axis='y') {
    this.turn(m,x,y,z,[[0,0],[0,r],[0,r],[h,top],[h,top],[h,0]],n,axis)
  }
  ring(m,x,y,z,r,t,n=48,sides=8,start=0,end=tau) {
    const section=circle(sides)
    for(let i=0;i<=n;i++) {
      const angle=start+(end-start)*i/n
      const dx=cos(angle), dz=sin(angle)
      for(let j=0;j<=sides;j++) {
        const [u,v]=section[j%sides]
        const k=this.vertex(m,x+(r+t*u)*dx,y+t*v,z+(r+t*u)*dz,u*dx,v,u*dz,i/n,j/sides)
        if (i && j) this.quad(k-sides-2,k-sides-1,k,k-1)
      }
    }
  }
  // Cut-away cushion faces and trim use profiles in world space.
  strip(m,rows,reverse=false) {
    for(let j=0;j<rows.length;j++) {
      const [left,right,normal] = rows[j]
      const k=this.vertex(m,...left,...normal,0,j)
      this.vertex(m,...right,...normal,1,j)
      if(j)this.quad(k-2,k-1,k+1,k,reverse)
    }
  }
  finish() {
    const used=this.indices.subarray(0,this.length)
    return {
      data:this.data.subarray(0,this.count*stride),
      indices:this.count<65536?new Uint16Array(used):used,
      count:this.count
    }
  }
}
