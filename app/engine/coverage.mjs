const { abs, min, max, ceil, floor, clz32 }=Math
// 5120 x 2880 samples at 64 x 64 take 135 words per surface.
// Iterate runs of set bits. Empty spans cost one test per 32 columns.
export function coverage(width,height,tile=96) {
  const nx=ceil(width/tile),ny=ceil(height/tile)
  const stride=ceil(nx/32),cells=new Uint32Array(stride*ny)
  const previous=new Uint32Array(cells.length)
  const rects=new Int32Array(4*ceil(nx/2)*ny),last=new Int32Array(nx)
  const spans=new Float32Array(rects.length)
  let eye,loX,loY,hiX,hiY
  function start(view,reuse=false) {
    eye=view
    if(reuse)previous.set(cells)
    cells.fill(0)
  }
  function reset() {
    // A primitive fully outside the view must stay outside even after
    // the three-sample filter guard is added to its bounding box.
    loX=width+tile
    loY=height+tile
    hiX=hiY=-tile
  }
  function bound(x,y,z,r=0) {
    const c=eye
    x-=c[0]
    y-=c[1]
    z-=c[2]
    const dx=x*c[4]+y*c[5]+z*c[6],dy=x*c[8]+y*c[9]+z*c[10]
    const d=c[3]?1:x*c[12]+y*c[13]+z*c[14]
    const near=c[3]?1:1/max(.012,d-r),far=c[3]?1:1/max(.012,d+r)
    const sx=width*.5,sy=height*.5
    loX=min(loX,sx*(1+c[16]*(dx-r)*(dx<r?near:far)))
    hiX=max(hiX,sx*(1+c[16]*(dx+r)*(dx> -r?near:far)))
    loY=min(loY,sy*(1+c[11]+c[17]*(dy-r)*(dy<r?near:far)))
    hiY=max(hiY,sy*(1+c[11]+c[17]*(dy+r)*(dy> -r?near:far)))
  }
  function flat(x,y,z,r) {
    bound(x-r,y,z-r)
    bound(x+r,y,z-r)
    bound(x-r,y,z+r)
    bound(x+r,y,z+r)
  }
  function rectangle(left,bottom,right,top){
    if(left>=right || bottom>=top)return
    const first=left>>>5,last=(right-1)>>>5
    const low=-1<<(left&31),high=0xffffffff>>>(-right&31)
    for(let k=first;k<=last;k++){
      const bits=(k===first?low:-1)&(k===last?high:-1)
      for(let i=bottom*stride+k;i<top*stride;i+=stride)cells[i]|=bits
    }
  }
  function mark() {
    const left=max(0,floor((loX-3)/tile)),bottom=max(0,floor((loY-3)/tile))
    const right=min(nx,ceil((hiX+3)/tile)),top=min(ny,ceil((hiY+3)/tile))
    rectangle(left,bottom,right,top)
  }
  // An untouched ball can stay in the live HDR and depth targets. When
  // restoring a tile also redraw any bodies or contact shadows it cuts.
  // Repeat to closure: shadows can overlap several neighbours in the rack.
  const boxes=new Int32Array(22*4)
  let live=0
  function locate(view){
    eye=view
    live=0
    for(let i=40;i<40+eye[32]*4;i+=4){
      if(eye[i+3]<=0)continue
      reset()
      bound(eye[i],eye[i+1],eye[i+2],eye[i+3])
      if(eye[i+3]>=eye[22]*.99998)flat(eye[i],.00015,eye[i+2],3.3*eye[22])
      const j=i-40
      boxes[j]=max(0,floor((loX-3)/tile))
      boxes[j+1]=max(0,floor((loY-3)/tile))
      boxes[j+2]=min(nx,ceil((hiX+3)/tile))
      boxes[j+3]=min(ny,ceil((hiY+3)/tile))
      if(boxes[j]<boxes[j+2] && boxes[j+1]<boxes[j+3])live|=1<<(j>>2)
    }
  }
  function touch(i){
    const left=boxes[i],right=boxes[i+2]
    const first=left>>>5,last=(right-1)>>>5
    for(let k=first;k<=last;k++){
      const bits=(k===first?-1<<(left&31):-1)&(k===last?0xffffffff>>>(-right&31):-1)
      for(let j=boxes[i+1]*stride+k;j<boxes[i+3]*stride;j+=stride)if(cells[j]&bits)return true
    }
    return false
  }
  function include(i){
    rectangle(boxes[i],boxes[i+1],boxes[i+2],boxes[i+3])
  }
  // On a clean surface the preceding locations have already been erased.
  // No need to save those tiles again when the rack spreads out.
  function coverRack(view){
    locate(view)
    for(let m=live;m;m&=m-1)include(4*(31-clz32(m&-m)))
    if(view[25]!==4)shade()
  }
  function affectedBalls(view,prior){
    if(!prior)return 0x3fffff
    for(let i=32;i<40;i++)if(view[i]!==prior[i])return 0x3fffff
    // Only a ball within sqrt(30) radii of a surface point can affect
    // that fragment. The xz projection and 6.5 radius bound also cover
    // a dropping neighbour and the short ray used for glossy reflections.
    const end=40+4*view[32],range=6.5*6.5*view[22]*view[22]
    let touched=0
    for(let i=40;i<end;i+=4){
      let changed=false
      for(let j=i;j<i+4;j++){
        if(view[j]!==prior[j] || view[j+88]!==prior[j+88] || view[j+176]!==prior[j+176]){
          changed=true
          break
        }
      }
      if(!changed)continue
      touched|=1<<((i-40)>>2)
      for(let k=40,bit=1;k<end;k+=4,bit<<=1){
        if(touched&bit)continue
        const ax=prior[k]-prior[i],az=prior[k+2]-prior[i+2]
        const bx=view[k]-view[i],bz=view[k+2]-view[i+2]
        if(ax*ax+az*az<=range || bx*bx+bz*bz<=range)touched|=bit
      }
    }
    return touched
  }
  function balls(view,unchanged,prior){
    let affected=0
    if(!unchanged){
      affected=affectedBalls(view,prior)
      for(let m=live&affected;m;m&=m-1)include(4*(31-clz32(m&-m)))
      locate(view)
      for(let m=live&affected;m;m&=m-1)include(4*(31-clz32(m&-m)))
    }
    eye=view
    // This is the only moving pass drawn underneath the balls.
    if(view[25]!==4)shade()
    let keep=live&~affected,before
    do{
      before=keep
      for(let m=before;m;m&=m-1){
        const bit=m&-m,i=4*(31-Math.clz32(bit))
        if(!touch(i))continue
        include(i)
        keep^=bit
      }
    }while(keep!==before && keep)
    return keep
  }
  function shaft(){
    // The cue fades to zero at a view depth of .19. Its .017 m envelope
    // can cross the near plane, so trim the centreline before projecting.
    const x=eye[24],y=eye[25],z=eye[26],dx=eye[28]-x,dy=eye[29]-y,dz=eye[30]-z
    const a=(x-eye[0])*eye[12]+(y-eye[1])*eye[13]+(z-eye[2])*eye[14]
    const step=dx*eye[12]+dy*eye[13]+dz*eye[14]
    if(max(a,a+step)<.172)return
    const lo=a<.172?(.172-a)/step:0,hi=a+step<.172?(.172-a)/step:1
    let u=lo
    for(let j=1;j<=8;j++){
      const v=lo+(hi-lo)*j/8
      reset()
      bound(x+dx*u,y+dy*u,z+dz*u,.017)
      bound(x+dx*v,y+dy*v,z+dz*v,.017)
      mark()
      u=v
    }
  }
  // Mark short sections of the taper. A single rectangle around the
  // tip and butt would include much of the table for a diagonal shot.
  // Clip the projected cloth rectangle against the lower viewport plane
  // in world space. Near the cushion a corner behind the camera can
  // otherwise expand a narrow shaft shadow to the entire screen width.
  function clothRect(a,b,c,d){
    const v=eye,k=1+v[11]
    const nx=k*v[12]+v[17]*v[8],nz=k*v[14]+v[17]*v[10]
    const offset=(k*v[13]+v[17]*v[9])*v[1]-.00001
    const ac=nx*(a-v[0])+nz*(c-v[2])-offset
    const bc=nx*(b-v[0])+nz*(c-v[2])-offset
    const ad=nx*(a-v[0])+nz*(d-v[2])-offset
    const bd=nx*(b-v[0])+nz*(d-v[2])-offset
    if(v[3] || min(ac,bc,ad,bd)>=0){
      bound(a,0,c);bound(a,0,d);bound(b,0,c);bound(b,0,d)
      return
    }
    if(max(ac,bc,ad,bd)<0)return
    if(ac>=0)bound(a,0,c)
    if(bc>=0)bound(b,0,c)
    if(ad>=0)bound(a,0,d)
    if(bd>=0)bound(b,0,d)
    if((ac>=0)!==(ad>=0))bound(a,0,c+(d-c)*ac/(ac-ad))
    if((bc>=0)!==(bd>=0))bound(b,0,c+(d-c)*bc/(bc-bd))
    if((ac>=0)!==(bc>=0))bound(a+(b-a)*ac/(ac-bc),0,c)
    if((ad>=0)!==(bd>=0))bound(a+(b-a)*ad/(ad-bd),0,d)
  }
  // The shaft contributes black with a Gaussian alpha. At this cutoff the
  // greatest possible attenuation is < 0.083 of one binary16 RGB step.
  // Include the maximum of (.008+.26*h)*sqrt(9.25-8*h) in the interval.
  function reach(lo,hi){
    if(8*lo>=9.25)return 0
    const h=max(lo,min(hi,9.25/12-.008/(3*.26)))
    return (.008+.26*h)*Math.sqrt(max(0,9.25-8*h))+.00012
  }
  function shade() {
    const dx=(eye[28]-eye[24])/8,dy=(eye[29]-eye[25])/8,dz=(eye[30]-eye[26])/8
    const len=Math.sqrt(dx*dx+dz*dz),tight=len>.005/8
    const nx=tight?abs(dz)/len:1,nz=tight?abs(dx)/len:1
    const w=eye[20]+.11,l=eye[21]+.11
    let x0=width,y0=height,x1=0,y1=0
    for(let j=0;j<8;j++){
      const x=eye[24]+j*dx,y=eye[25]+j*dy,z=eye[26]+j*dz
      const hi=max(y,y+dy)
      const r=tight?reach(min(y,y+dy),hi):4.5*(.008+hi*.26)
      if(!r)continue
      // Only the end caps extend beyond the perpendicular projection.
      const cap=!tight?0:!j?reach(y,y):j===7?reach(y+dy,y+dy):0
      const rx=max(r*nx,cap)+.0001,rz=max(r*nz,cap)+.0001
      const a=max(-w,min(x,x+dx)-rx),b=min(w,max(x,x+dx)+rx)
      const c=max(-l,min(z,z+dz)-rz),d=min(l,max(z,z+dz)+rz)
      if(a>b || c>d)continue
      reset()
      clothRect(a,b,c,d)
      mark()
      x0=min(x0,loX);x1=max(x1,hiX)
      y0=min(y0,loY);y1=max(y1,hiY)
    }
    const left=max(0,floor(x0-3)),bottom=max(0,floor(y0-3))
    return [left,bottom,max(0,min(width,ceil(x1+3))-left),max(0,min(height,ceil(y1+3))-bottom)]
  }
  function guides(batch) {
    if(!batch.instances)return
    const a=batch.values
    if(a.length>4096)return all()
    for(let i=0;i<a.length;i+=8){
      const r=abs(a[i+5])
      const x=a[i],z=a[i+1],dx=a[i+2]-x,dz=a[i+3]-z
      const count=a[i+5]>0?max(1,ceil(max(abs(dx),abs(dz))*6)):1
      for(let k=0;k<count;k++){
        reset()
        flat(x+dx*k/count,a[i+4],z+dz*k/count,r)
        if(a[i+5]>0)flat(x+dx*(k+1)/count,a[i+4],z+dz*(k+1)/count,r)
        mark()
      }
    }
  }
  function box(x,y,right,top){
    loX=x
    loY=y
    hiX=right
    hiY=top
    mark()
  }
  function all(){rectangle(0,0,nx,ny)}
  function effect([x,z,id,t]){
    reset()
    flat(x,.0011,z,t<0?.06:id===1?.38:.26)
    mark()
  }
  function regions(visit,union=false){
    let n=0
    last.fill(-1)
    for(let y=0;y<ny;y++){
      let start=-1
      for(let k=0;k<stride;k++){
        const i=y*stride+k
        let mask=cells[i]|(union?previous[i]:0)
        while(mask){
          const bit=mask&-mask,next=(mask+bit)|0
          const left=32*k+31-clz32(bit)
          const end=32*k+(next?31-clz32(next&-next):32)
          mask&=next
          if(start<0)start=left
          // Join runs crossing a word boundary before merging equal rows.
          if(!next && k+1<stride && ((cells[i+1]|(union?previous[i+1]:0))&1))break
          // Runs with the same left and right edges can continue even
          // when another run was emitted between them in the last row.
          const prev=last[start]
          if(prev>=0 && rects[prev+2]===end && rects[prev+3]===y){
            rects[prev+3]=y+1
          }else{
            last[start]=n
            rects[n++]=start
            rects[n++]=y
            rects[n++]=end
            rects[n++]=y+1
          }
          start=-1
        }
      }
    }
    for(let i=0;i<n;i+=4)
      visit(tile*rects[i],tile*rects[i+1],min(width,tile*rects[i+2]),min(height,tile*rects[i+3]))
  }
  let count=0
  function append(x,y,right,top){
    spans[count++]=2*x/width-1
    spans[count++]=2*y/height-1
    spans[count++]=2*right/width-1
    spans[count++]=2*top/height-1
  }
  function pack(union=false){
    count=0
    regions(append,union)
    return count/4
  }
  return {start,locate,coverRack,balls,shaft,shade,guides,effect,box,all,regions,spans,pack}
}
