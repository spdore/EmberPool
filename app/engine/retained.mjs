import { frameFloats } from './gpu.mjs'

// Keep a clean background only when the exact same camera is used twice.
// A damaged tile restores colour AND depth, including coverage at pocket lips.
export const tileVertex=`
layout(location=0)in vec4 region;
void main(){
  vec2 xy=vec2(gl_VertexID&1,gl_VertexID>>1);
  gl_Position=vec4(mix(region.xy,region.zw,xy),0.,1.);
}`
const { abs, min, max, ceil, floor }=Math
const tile=96
export function coverage(width,height) {
  const nx=ceil(width/tile),ny=ceil(height/tile)
  const cells=new Uint8Array(nx*ny)
  const previous=new Uint8Array(nx*ny)
  const spans=new Float32Array(nx*ny*4)
  let eye,loX,loY,hiX,hiY
  function start(view,reuse=false) {
    eye=view
    if(reuse)previous.set(cells)
    cells.fill(0)
  }
  function reset() {
    loX=width
    loY=height
    hiX=hiY=0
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
  function mark() {
    const left=max(0,floor((loX-3)/tile)),bottom=max(0,floor((loY-3)/tile))
    const right=min(nx,ceil((hiX+3)/tile)),top=min(ny,ceil((hiY+3)/tile))
    if(left>=right)return
    for(let i=bottom;i<top;i++)cells.fill(1,i*nx+left,i*nx+right)
  }
  function balls() {
    for(let i=40;i<40+eye[32]*4;i+=4) {
      if(eye[i+3]<=0)continue
      reset()
      bound(eye[i],eye[i+1],eye[i+2],eye[i+3])
      if(eye[i+3]>=eye[22]*.99998)flat(eye[i],.00015,eye[i+2],3.3*eye[22])
      mark()
    }
  }
  function shaft(){
    reset()
    for(let i=24;i<=28;i+=4)bound(eye[i],eye[i+1],eye[i+2],.017)
    mark()
  }
  function shade() {
    reset()
    for(let i=24;i<=28;i+=4)flat(eye[i],0,eye[i+2],4.5*(.008+eye[i+1]*.26))
    mark()
    const left=max(0,floor(loX-3)),bottom=max(0,floor(loY-3))
    return [left,bottom,max(0,min(width,ceil(hiX+3))-left),max(0,min(height,ceil(hiY+3))-bottom)]
  }
  function guides(batch) {
    if(!batch.instances)return
    const a=batch.values
    if(a.length>4096)return all()
    for(let i=0;i<a.length;i+=8){
      reset()
      const r=abs(a[i+5])
      flat(a[i],a[i+4],a[i+1],r)
      if(a[i+5]>0)flat(a[i+2],a[i+4],a[i+3],r)
      mark()
    }
  }
  function all(){cells.fill(1)}
  function effect([x,z,id,t]){
    reset()
    flat(x,.0011,z,t<0?.06:id===1?.38:.26)
    mark()
  }
  function regions(visit,union=false){
    let x0,y0,x1,y1
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      if(!cells[y*nx+x] && !(union && previous[y*nx+x]))continue
      const left=x
      while(x+1<nx && (cells[y*nx+x+1] || (union && previous[y*nx+x+1])))x++
      // Merge adjacent equal spans, including the full-frame chalk effect.
      const right=min(width,tile*(x+1))
      if(x0!==tile*left || x1!==right || y1!==tile*y){
        if(y1)visit(x0,y0,x1,y1)
        x0=tile*left
        x1=right
        y0=tile*y
      }
      y1=min(height,tile*(y+1))
    }
    if(y1)visit(x0,y0,x1,y1)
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
  return {start,balls,shaft,shade,guides,effect,all,regions,spans,pack}
}

export function background(gl) {
  const vao=gl.createVertexArray(),buf=gl.createBuffer()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER,buf)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,16,0)
  gl.vertexAttribDivisor(0,1)
  gl.bindVertexArray(null)
  let fbo,color,depth,width,height,hdr,damage,prior,age=0,cacheable
  let resolved,image,repeated=false
  let lastMain,lastTop,hadCue,animated
  const pose=new Float32Array(frameFloats),model=new Float32Array(16)
  const stats={hits:0,captures:0,repeats:0,bytes:0,enabled:true}
  function resize(w,h,floating) {
    if(fbo) {
      gl.deleteFramebuffer(fbo)
      gl.deleteRenderbuffer(color)
      gl.deleteRenderbuffer(depth)
      fbo=color=depth=null
      if(resolved){
        gl.deleteFramebuffer(resolved)
        gl.deleteRenderbuffer(image)
        resolved=image=null
      }
    }
    prior=null
    age=0
    width=w
    height=h
    hdr=floating
    damage=coverage(w,h)
    stats.bytes=0
    // Avoid reserving another 380 MiB on large 4K displays.
    cacheable=w*h<=16777216
  }
  function storage(format,attachment,w=width,h=height){
    const buffer=gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER,buffer)
    gl.renderbufferStorage(gl.RENDERBUFFER,format,w,h)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,attachment,gl.RENDERBUFFER,buffer)
    return buffer
  }
  function allocate(){
    fbo=gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    color=storage(hdr?gl.RGBA16F:gl.RGBA8,gl.COLOR_ATTACHMENT0)
    depth=storage(gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT)
    cacheable=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE
    gl.bindBuffer(gl.ARRAY_BUFFER,buf)
    gl.bufferData(gl.ARRAY_BUFFER,damage.spans.byteLength,gl.STREAM_DRAW)
    if(!cacheable)return
    stats.bytes=width*height*(hdr?12:8)
    // Keep the fully resolved colour at display resolution only. The
    // browser's default framebuffer need not survive a presentation.
    // Cap this optional allocation at 16 MiB even on the 1x fallback.
    if(gl.canvas.width*gl.canvas.height>4194304)return
    resolved=gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER,resolved)
    image=storage(gl.RGBA8,gl.COLOR_ATTACHMENT0,gl.canvas.width,gl.canvas.height)
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE){
      stats.bytes+=gl.canvas.width*gl.canvas.height*4
    }else{
      gl.deleteFramebuffer(resolved)
      gl.deleteRenderbuffer(image)
      resolved=image=null
    }
  }
  function copy(x,y,right,top){
    // A D24 -> float -> gl_FragDepth round trip can change the last bit.
    // Blit matching formats so coplanar shaft and contact shadows agree.
    gl.blitFramebuffer(x,y,right,top,x,y,right,top,gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST)
  }
  function tiles(pass){
    const n=damage.pack(true)
    if(!n)return
    gl.useProgram(pass)
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER,buf)
    gl.bufferSubData(gl.ARRAY_BUFFER,0,damage.spans,0,n*4)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n)
  }
  function equal(a,b,start=0,end=a.length){
    for(let i=start;i<end;i++)if(a[i]!==b[i])return false
    return true
  }
  function begin(view,table,output,cue,paths,moving) {
    const same=prior===table && stats.enabled && equal(view,pose,0,24)
    prior=table
    age=cacheable && same?min(2,age+1):0
    // A stationary aim can present the saved image directly. Path uploads
    // replace their arrays, including asynchronous shot previews. Effects
    // and chalk use separate time uniforms and always invalidate the image.
    const main=paths?.main.values,top=paths?.top.values
    // At 4K a second full background is too large. Finish discards only
    // depth, so we can resolve the existing HDR colour again at no extra
    // storage cost. The first change still draws the entire scene.
    repeated=(cacheable?age===2:same) && !moving && !animated && hadCue===!!cue &&
      main===lastMain && top===lastTop && equal(view,pose,24) && (!cue || equal(cue,model))
    if(repeated){
      stats.hits++
      stats.repeats++
      return true
    }
    pose.set(view)
    if(cue)model.set(cue)
    hadCue=!!cue
    lastMain=main
    lastTop=top
    animated=moving
    if(age===1 && !fbo){
      allocate()
      gl.bindFramebuffer(gl.FRAMEBUFFER,output)
      if(!cacheable)age=0
    }
    if(age===2) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fbo)
      damage.regions(copy)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,output)
      stats.hits++
    }
    damage.start(view,age===2)
    return age===2
  }
  function save(output){
    if(age!==1)return
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,fbo)
    copy(0,0,width,height)
    gl.bindFramebuffer(gl.FRAMEBUFFER,output)
    stats.captures++
  }
  function present(full,partial,w,h){
    const output=age?resolved:null
    gl.bindFramebuffer(gl.FRAMEBUFFER,output)
    if(output && age===2){
      // Resolve both the old and the new footprints, including the
      // three-sample border in mark() for the neighbouring HDR taps.
      if(!repeated)tiles(partial)
    }else{
      gl.useProgram(full)
      gl.bindVertexArray(null)
      gl.drawArrays(gl.TRIANGLES,0,3)
    }
    if(output){
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
      gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
    }
  }
  return {begin,resize,save,present,stats,get repeated(){return repeated},
    get tracked(){return age?damage:null},get damage(){return damage}}
}
