// Sparse high-resolution background. Only tiles that dynamic layers can
// overwrite need a second copy. Keep their original HDR and D32F samples,
// always at 1:1 scale. Slots remain valid until a camera change or a refill.
export const pageSize=128
const {ceil,min}=Math
export function pageLayout(width,height,side=3072){
  const size=pageSize,nx=ceil(width/size),ny=ceil(height/size)
  const stride=side/size,capacity=stride*stride
  const slots=new Uint16Array(nx*ny),wanted=new Uint16Array(capacity)
  const vertices=new Float32Array(capacity*6),copies=new Int32Array(capacity*6)
  let used=0,count=0,loads=0,missing=0
  function forget(){slots.fill(0);used=count=loads=0}
  function visit(x,y,right,top){
    for(let s=y;s<top;s+=size){
      for(let p=x;p<right;p+=size){
        if(count>=capacity){count=capacity+1;return}
        const id=(s/size)*nx+p/size
        wanted[count++]=id
        if(!slots[id])missing++
      }
    }
  }
  // Call after restoring the preceding frame. At that point every source
  // tile is clean, including those not seen during the last viewport.
  function plan(area){
    count=loads=missing=0
    area.regions(visit)
    if(count>capacity){forget();return false}
    if(used+missing>capacity){slots.fill(0);used=0}
    for(let i=0;i<count;i++){
      const id=wanted[i],x=(id%nx)*size,y=Math.floor(id/nx)*size
      const r=min(x+size,width),t=min(y+size,height)
      const saved=slots[id]
      if(!saved)slots[id]=++used
      const slot=slots[id]-1,dx=slot%stride*size,dy=Math.floor(slot/stride)*size
      const j=i*6
      vertices[j]=x*2/width-1;vertices[j+1]=y*2/height-1
      vertices[j+2]=r*2/width-1;vertices[j+3]=t*2/height-1
      vertices[j+4]=dx-x;vertices[j+5]=dy-y
      if(saved)continue
      // Merge horizontally adjacent copies in both coordinate systems.
      const k=loads*6
      if(k && copies[k-4]===x && copies[k-5]===y && copies[k-1]===dy &&
         copies[k-2]+x-copies[k-6]===dx)copies[k-4]=r
      else{
        copies[k]=x;copies[k+1]=y;copies[k+2]=r;copies[k+3]=t
        copies[k+4]=dx;copies[k+5]=dy
        loads++
      }
    }
    return true
  }
  return {forget,plan,side,vertices,copies,get count(){return count},get loads(){return loads}}
}

export function pageCache(gl,width,height,hdr,z,program,stats){
  // The normal 4K rack needs fewer than 200 tiles. Grow once, only
  // when a close-up, chalk or a long shot path needs more than 256.
  let layout=pageLayout(width,height,2048),bytes=0
  let fbo,color,depth,vao,buf,valid=false,failed=false
  function release(){
    if(fbo)gl.deleteFramebuffer(fbo)
    if(color)gl.deleteTexture(color)
    if(depth)gl.deleteTexture(depth)
    if(vao)gl.deleteVertexArray(vao)
    if(buf)gl.deleteBuffer(buf)
    fbo=color=depth=vao=buf=null
    valid=false
    stats.bytes-=bytes
    bytes=0
  }
  function texture(unit,format,attachment){
    const target=gl.TEXTURE_2D,resource=gl.createTexture()
    if(!resource)return null
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindTexture(target,resource)
    gl.texStorage2D(target,1,format,layout.side,layout.side)
    gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,attachment,target,resource,0)
    return resource
  }
  function allocate(output){
    const {side,vertices}=layout
    fbo=gl.createFramebuffer()
    if(!fbo)return false
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    color=texture(14,hdr?gl.RGBA16F:gl.RGBA8,gl.COLOR_ATTACHMENT0)
    depth=texture(15,z,gl.DEPTH_ATTACHMENT)
    gl.activeTexture(gl.TEXTURE0)
    const ok=color && depth && gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER,output)
    if(!ok)return false
    vao=gl.createVertexArray()
    buf=gl.createBuffer()
    if(!vao||!buf)return false
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER,buf)
    gl.bufferData(gl.ARRAY_BUFFER,vertices.byteLength,gl.STREAM_DRAW)
    for(let i=0;i<2;i++){
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,i?2:4,gl.FLOAT,false,24,i*16)
      gl.vertexAttribDivisor(i,1)
    }
    gl.bindVertexArray(null)
    bytes=side*side*(hdr?12:8)
    stats.bytes+=bytes
    return true
  }
  function restore(){
    if(!valid)return false
    if(layout.count){
      gl.depthFunc(gl.ALWAYS)
      gl.useProgram(program)
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER,buf)
      gl.bufferSubData(gl.ARRAY_BUFFER,0,layout.vertices,0,layout.count*6)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,layout.count)
      gl.depthFunc(gl.LESS)
    }
    valid=false
    stats.hits++
    return true
  }
  function save(output){
    if(layout.loads){
      const {copies}=layout
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,fbo)
      const mask=gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT
      for(let i=0;i<layout.loads*6;i+=6){
        const x=copies[i],y=copies[i+1],r=copies[i+2],t=copies[i+3]
        const a=copies[i+4],b=copies[i+5]
        gl.blitFramebuffer(x,y,r,t,a,b,a+r-x,b+t-y,mask,gl.NEAREST)
      }
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,output)
      stats.captures++
    }
    valid=true
  }
  function prepare(output,area,view,cue,paths,moving){
    if(failed)return false
    area.coverRack(view)
    if(cue)area.shaft()
    if(paths){
      area.guides(paths.main)
      area.guides(paths.top)
    }
    if(moving?.pulse)area.effect(moving.pulse)
    if(moving?.chalk)area.box(0,0,.31*width+3,.60*height+3)
    if(!layout.plan(area)){
      if(layout.side===3072){stats.overflow++;return false}
      const larger=pageLayout(width,height)
      if(!larger.plan(area)){stats.overflow++;return false}
      // The previous frame was restored in full before prepare(). Every
      // tile in the larger atlas can now be taken from the live surface.
      release()
      layout=larger
      stats.grows++
    }
    stats.peakPages=Math.max(stats.peakPages,layout.count)
    if(!fbo && !allocate(output)){
      failed=true
      release()
      return false
    }
    return true
  }
  function reset(){valid=false;layout.forget()}
  return {release,save,restore,prepare,reset,get valid(){return valid},get failed(){return failed}}
}
