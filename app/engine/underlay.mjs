// Copy the cloth and its original depth BEFORE drawing the opaque rack.
// The projection matches ballVertex. Any uncertain near-plane case or a
// rack too large for the bounded scratch target uses the full redraw path.
const {min,max,sqrt,ceil,floor}=Math
export function underlay(view,width,height,size) {
  const list=[]
  for(let i=40;i<40+view[32]*4;i+=4){
    const r=view[i+3]
    if(r<=0)continue
    const x=view[i]-view[0],y=view[i+1]-view[1],z=view[i+2]-view[2]
    const d=x*view[12]+y*view[13]+z*view[14]
    if(d<r-.0001)continue
    if(d<=r+.0001)return null
    let u=x*view[4]+y*view[5]+z*view[6],v=x*view[8]+y*view[9]+z*view[10],a=r,b=r
    if(!view[3]){
      const k=d*d-r*r
      a=r*sqrt(u*u+k)/k
      b=r*sqrt(v*v+k)/k
      u*=d/k
      v*=d/k
    }
    const l=max(0,floor(width*.5*(1+view[7]+view[16]*(u-a))-3))
    const s=max(0,floor(height*.5*(1+view[11]+view[17]*(v-b))-3))
    const w=min(width,ceil(width*.5*(1+view[7]+view[16]*(u+a))+3))-l
    const h=min(height,ceil(height*.5*(1+view[11]+view[17]*(v+b))+3))-s
    if(w<=0 || h<=0)continue
    if(w>size || h>size)return null
    // Neighbouring balls in a tight rack often overlap. Merge copies
    // only when the union uses no more space than the separate boxes.
    let box={l,s,w,h}
    for(let j=list.length-1;j>=0;j--){
      const q=list[j],l=min(box.l,q.l),s=min(box.s,q.s)
      const w=max(box.l+box.w,q.l+q.w)-l,h=max(box.s+box.h,q.s+q.h)-s
      if(w<=size && h<=size && w*h<=box.w*box.h+q.w*q.h){
        box={l,s,w,h}
        list.splice(j,1)
      }
    }
    list.push(box)
  }
  list.sort((a,b)=>b.h-a.h)
  let x=0,y=0,top=0
  for(const q of list){
    if(x+q.w>size){x=0;y=top}
    if(y+q.h>size)return null
    q.x=x
    q.y=y
    x+=q.w
    top=max(top,y+q.h)
  }
  return list
}
