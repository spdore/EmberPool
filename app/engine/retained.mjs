import { program,link } from './gpu.mjs'

// Keep a clean background only when the exact same camera is used twice.
// A damaged tile restores colour AND depth, including coverage at pocket lips.
const vertex=`
layout(location=0)in vec4 region;
void main(){
  vec2 xy=vec2(gl_VertexID&1,gl_VertexID>>1);
  gl_Position=vec4(mix(region.xy,region.zw,xy),0.,1.);
}`
const fragment=`
uniform sampler2D baseColor,baseDepth;
out vec4 pixel;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  gl_FragDepth=texelFetch(baseDepth,p,0).r;
  pixel=texelFetch(baseColor,p,0);
}`

const { abs, min, max, ceil, floor }=Math
const tile=96
export function coverage(width,height) {
  const nx=ceil(width/tile),ny=ceil(height/tile)
  const cells=new Uint8Array(nx*ny)
  const spans=new Float32Array(nx*ny*4)
  let eye,loX,loY,hiX,hiY
  function start(view) {
    eye=view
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
  function pack(){
    let count=0
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      if(!cells[y*nx+x])continue
      const left=x
      while(x+1<nx && cells[y*nx+x+1])x++
      spans[count++]=2*tile*left/width-1
      spans[count++]=2*tile*y/height-1
      spans[count++]=min(1,2*tile*(x+1)/width-1)
      spans[count++]=min(1,2*tile*(y+1)/height-1)
    }
    return count/4
  }
  return {start,balls,shaft,shade,guides,effect,all,spans,pack}
}

export function background(gl) {
  const restore=link(gl,program(gl,'Restore',vertex,fragment),{baseColor:11,baseDepth:12})
  const vao=gl.createVertexArray(),buf=gl.createBuffer()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER,buf)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,16,0)
  gl.vertexAttribDivisor(0,1)
  gl.bindVertexArray(null)
  let fbo,color,depth,width,height,hdr,damage,prior,age=0,cacheable
  const pose=new Float32Array(24)
  const stats={hits:0,captures:0,bytes:0,enabled:true}
  function resize(w,h,floating) {
    if(fbo) {
      gl.deleteFramebuffer(fbo)
      gl.deleteTexture(color)
      gl.deleteTexture(depth)
      fbo=color=depth=null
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
  function allocate(){
    fbo=gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    function storage(unit,format,attachment) {
      const texture=gl.createTexture()
      gl.activeTexture(gl.TEXTURE0+unit)
      gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.texStorage2D(gl.TEXTURE_2D,1,format,width,height)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,attachment,gl.TEXTURE_2D,texture,0)
      return texture
    }
    color=storage(11,hdr?gl.RGBA16F:gl.RGBA8,gl.COLOR_ATTACHMENT0)
    depth=storage(12,gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT)
    cacheable=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE
    gl.activeTexture(gl.TEXTURE0)
    gl.bindBuffer(gl.ARRAY_BUFFER,buf)
    gl.bufferData(gl.ARRAY_BUFFER,damage.spans.byteLength,gl.STREAM_DRAW)
    if(cacheable)stats.bytes=width*height*(hdr?12:8)
  }
  function begin(view,table,output) {
    let same=prior===table && stats.enabled && cacheable
    if(same)for(let i=0;i<pose.length;i++){
      if(view[i]!==pose[i]){same=false;break}
    }
    prior=table
    pose.set(view.subarray(0,24))
    age=same?min(2,age+1):0
    if(age===1 && !fbo){
      allocate()
      gl.bindFramebuffer(gl.FRAMEBUFFER,output)
      if(!cacheable)age=0
    }
    if(age===2) {
      const n=damage.pack()
      if(n) {
        gl.useProgram(restore)
        gl.bindVertexArray(vao)
        gl.bindBuffer(gl.ARRAY_BUFFER,buf)
        gl.bufferSubData(gl.ARRAY_BUFFER,0,damage.spans,0,n*4)
        gl.depthFunc(gl.ALWAYS)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n)
        gl.depthFunc(gl.LESS)
      }
      stats.hits++
    }
    damage.start(view)
    return age===2
  }
  function save(output){
    if(age!==1)return
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,fbo)
    gl.blitFramebuffer(0,0,width,height,0,0,width,height,gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER,output)
    stats.captures++
  }
  return {begin,resize,save,stats,get tracked(){return age?damage:null},get damage(){return damage}}
}
