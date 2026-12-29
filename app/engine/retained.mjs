import { coverage } from './coverage.mjs'
import { underlay } from './underlay.mjs'
import { pageCache,pageSize } from './pages.mjs'
import { frameFloats } from './gpu.mjs'
export { coverage }

// Keep a clean background only when the exact same camera is used twice.
// A damaged tile restores colour AND depth, including coverage at pocket lips.
export const tileVertex=`
layout(location=0)in vec4 region;
layout(location=1)in vec2 pageOffset;
flat out ivec2 offsetPixels;
void main(){
  vec2 xy=vec2(gl_VertexID&1,gl_VertexID>>1);
  offsetPixels=ivec2(pageOffset);
  gl_Position=vec4(mix(region.xy,region.zw,xy),0.,1.);
}`
// Keep D32F throughout. Converting D24 to a normalized texture value and
// back can break the EQUAL test for the cue shadow on the felt.
export const restoreTile=`
uniform sampler2D cleanColor,cleanDepth;
flat in ivec2 offsetPixels;
out vec4 pixel;
void main(){
  ivec2 at=ivec2(gl_FragCoord.xy)+offsetPixels;
  pixel=texelFetch(cleanColor,at,0);
  gl_FragDepth=texelFetch(cleanDepth,at,0).r;
}`
// With the opaque rack in the saved image, every subsequent layer
// reads depth but leaves it unchanged. Do not fetch or export D32F.
export const restoreColor=`
uniform sampler2D cleanColor;
out vec4 pixel;
void main(){
  pixel=texelFetch(cleanColor,ivec2(gl_FragCoord.xy),0);
}`
const { min }=Math
export function background(gl,restore,colorPass) {
  const vao=gl.createVertexArray(),buf=gl.createBuffer()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER,buf)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,16,0)
  gl.vertexAttribDivisor(0,1)
  gl.bindVertexArray(null)
  let fbo,color,depth,width,height,hdr,damage,prior,age=0,cacheable,depthFormat,textureCache
  let resolved,image,displayTried,repeated=false,bodies=false,depthDirty=false
  let patch,baseColor,baseDepth,side,boxes
  let pages
  let lastMain,lastTop,hadCue,animated,cameraChanged
  const pose=new Float32Array(frameFloats),model=new Float32Array(16)
  const stats={hits:0,captures:0,repeats:0,bytes:0,enabled:true,saved:0,restored:0,peakPages:0,overflow:0,grows:0}
  function freePatch(){
    if(patch){
      gl.deleteFramebuffer(patch)
      gl.deleteRenderbuffer(baseColor)
      gl.deleteRenderbuffer(baseDepth)
      patch=baseColor=baseDepth=null
    }
    boxes=null
  }
  function release(){
    pages?.release()
    pages=null
    freePatch()
    if(fbo) {
      gl.deleteFramebuffer(fbo)
      if(textureCache){
        gl.deleteTexture(color)
        gl.deleteTexture(depth)
      }else{
        gl.deleteRenderbuffer(color)
        gl.deleteRenderbuffer(depth)
      }
      fbo=color=depth=null
    }
    freeDisplay()
  }
  function freeDisplay(){
    if(resolved){
      gl.deleteFramebuffer(resolved)
      gl.deleteRenderbuffer(image)
      resolved=image=null
    }
    displayTried=false
  }
  function resize(w,h,floating,z=gl.DEPTH_COMPONENT24) {
    release()
    prior=null
    age=0
    bodies=false
    width=w
    height=h
    hdr=floating
    depthFormat=z
    textureCache=!!restore && z===gl.DEPTH_COMPONENT32F
    // At most 704² samples including depth, just under 5.7 MiB.
    side=min(704,Math.max(192,32*Math.ceil(Math.sqrt(w*h/18)/32)))
    stats.bytes=0
    // Avoid reserving another 380 MiB on large 4K displays.
    cacheable=w*h<=16777216
    if(!cacheable && w*h<=36000000 && textureCache)
      pages=pageCache(gl,w,h,hdr,z,restore,stats)
    damage=coverage(w,h,pages?pageSize:textureCache?64:96)
  }
  function storage(format,attachment,w=width,h=height){
    const buffer=gl.createRenderbuffer()
    if(!buffer)return null
    gl.bindRenderbuffer(gl.RENDERBUFFER,buffer)
    gl.renderbufferStorage(gl.RENDERBUFFER,format,w,h)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,attachment,gl.RENDERBUFFER,buffer)
    return buffer
  }
  function sampled(unit,format,attachment){
    const target=gl.TEXTURE_2D,tex=gl.createTexture()
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindTexture(target,tex)
    gl.texStorage2D(target,1,format,width,height)
    gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,attachment,target,tex,0)
    return tex
  }
  function allocate(){
    fbo=gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    const format=hdr?gl.RGBA16F:gl.RGBA8
    if(textureCache){
      color=sampled(14,format,gl.COLOR_ATTACHMENT0)
      depth=sampled(15,depthFormat,gl.DEPTH_ATTACHMENT)
      gl.activeTexture(gl.TEXTURE0)
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){
        release()
        textureCache=false
        return allocate()
      }
    }else{
      color=storage(format,gl.COLOR_ATTACHMENT0)
      depth=storage(depthFormat,gl.DEPTH_ATTACHMENT)
    }
    cacheable=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE
    if(!cacheable){release();return}
    stats.bytes=width*height*(hdr?12:8)
    allocateDisplay()
  }
  function allocateDisplay(){
    displayTried=true
    gl.bindBuffer(gl.ARRAY_BUFFER,buf)
    gl.bufferData(gl.ARRAY_BUFFER,damage.spans.byteLength,gl.STREAM_DRAW)
    // Keep the fully resolved colour at display resolution only. The
    // browser's default framebuffer need not survive a presentation.
    // Even the largest paged atlas plus display stays below 144 MiB.
    if(gl.canvas.width*gl.canvas.height>(pages?9000000:4194304))return
    resolved=gl.createFramebuffer()
    if(!resolved)return
    gl.bindFramebuffer(gl.FRAMEBUFFER,resolved)
    image=storage(gl.RGBA8,gl.COLOR_ATTACHMENT0,gl.canvas.width,gl.canvas.height)
    if(image && gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE){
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
  function transfer(save,output){
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,save?output:patch)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,save?patch:fbo)
    const mask=gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT
    for(const {l,s,w,h,x,y} of boxes){
      if(save)gl.blitFramebuffer(l,s,l+w,s+h,x,y,x+w,y+h,mask,gl.NEAREST)
      else gl.blitFramebuffer(x,y,x+w,y+h,l,s,l+w,s+h,mask,gl.NEAREST)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,output)
  }
  function saveBare(output){
    if(age!==1 || !bodies || !side)return
    boxes=underlay(pose,width,height,side)
    if(!boxes)return
    if(!patch){
      patch=gl.createFramebuffer()
      if(!patch){boxes=null;side=0;return}
      gl.bindFramebuffer(gl.FRAMEBUFFER,patch)
      baseColor=storage(hdr?gl.RGBA16F:gl.RGBA8,gl.COLOR_ATTACHMENT0,side,side)
      baseDepth=storage(depthFormat,gl.DEPTH_ATTACHMENT,side,side)
      if(!baseColor || !baseDepth || gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){
        freePatch()
        side=0
        gl.bindFramebuffer(gl.FRAMEBUFFER,output)
        return
      }
      stats.bytes+=side*side*(hdr?12:8)
    }
    transfer(true,output)
    stats.saved++
  }
  function tiles(pass,union){
    const n=damage.pack(union)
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
  function begin(view,table,output,cue,paths,moving,stationary,redraw=false,discard=false) {
    cameraChanged=prior===table && !equal(view,pose,0,20)
    const same=!discard && !cameraChanged && prior===table && stats.enabled && equal(view,pose,20,24)
    prior=table
    age=cacheable && same?min(2,age+1):0
    // A stationary aim can present the saved image directly. Path uploads
    // replace their arrays, including asynchronous shot previews. Effects
    // and chalk use separate time uniforms and always invalidate the image.
    const main=paths?.main.values,top=paths?.top.values
    // At 4K a stationary image needs no extra storage. When it changes,
    // keep only the underlying samples touched by dynamic geometry.
    repeated=!redraw && (cacheable?age===2:same) && !moving && !animated && hadCue===!!cue &&
      main===lastMain && top===lastTop && equal(view,pose,24) && (!cue || equal(cue,model))
    if(repeated){
      if(pages?.valid)age=2
      stats.hits++
      stats.repeats++
      return true
    }
    const unchanged=age===2 && equal(view,pose,32)
    // A perspective close-up can cover hundreds of thousands of samples
    // with just the white ball. Save opaque spheres with the room while
    // aiming. Restore the bare rack on the first change to any position,
    // radius, dye or quaternion (including network corrections).
    let previous=pose
    if(age===2 && bodies && !unchanged){
      if(boxes){
        transfer(false,output)
        boxes=null
        bodies=false
        previous=null // Erase every old sphere before drawing the new rack.
        stats.restored++
      }else{
        age=1
        stationary=false
      }
    }
    const preserved=age===2?damage.balls(view,unchanged,previous):0
    pose.set(view)
    if(cue)model.set(cue)
    hadCue=!!cue
    lastMain=main
    lastTop=top
    animated=moving
    if(pages){
      damage.start(view,pages.valid)
      if(!same){pages.reset();return false}
      const clean=pages.restore()
      if(pages.prepare(output,damage,view,cue,paths,moving)){
        age=clean?2:1
        if(clean)pages.save(output)
        if(!displayTried){
          allocateDisplay()
          gl.bindFramebuffer(gl.FRAMEBUFFER,output)
        }
      }else if(pages.failed && resolved){
        freeDisplay()
        stats.bytes=0
      }
      return clean
    }
    if(age===1 && !fbo){
      allocate()
      gl.bindFramebuffer(gl.FRAMEBUFFER,output)
      if(!cacheable)age=0
    }
    if(age!==2){
      bodies=age===1 && !!stationary
      boxes=null
    }
    if(age===1)damage.locate(view)
    if(age===2) {
      // All 22 skip bits fit exactly in the unused FP32 lane of state.
      view[34]=preserved
      if(textureCache && bodies && !depthDirty && colorPass){
        gl.disable(gl.DEPTH_TEST)
        tiles(colorPass,false)
        gl.enable(gl.DEPTH_TEST)
      }else if(textureCache){
        gl.depthFunc(gl.ALWAYS)
        tiles(restore,false)
        gl.depthFunc(gl.LESS)
      }else{
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fbo)
        damage.regions(copy)
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,output)
      }
      stats.hits++
    }
    depthDirty=false
    damage.start(view,age===2)
    return age===2
  }
  function save(output){
    if(age!==1)return
    if(pages)return pages.save(output)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,fbo)
    copy(0,0,width,height)
    gl.bindFramebuffer(gl.FRAMEBUFFER,output)
    stats.captures++
  }
  function present(full,partial,w,h,destination=null){
    const output=age?resolved:null
    gl.bindFramebuffer(gl.FRAMEBUFFER,output||destination)
    if(output && age===2){
      // Resolve both the old and the new footprints, including the
      // three-sample border in mark() for the neighbouring HDR taps.
      if(!repeated)tiles(partial,true)
    }else{
      gl.useProgram(full)
      gl.bindVertexArray(null)
      gl.drawArrays(gl.TRIANGLES,0,3)
    }
    if(output){
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,destination)
      gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
    }
    if(destination)gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  }
  return {begin,resize,saveBare,save,present,stats,get repeated(){return repeated},get bodies(){return bodies},
    invalidateDepth(){depthDirty=true},get cameraChanged(){return cameraChanged},
    get tracked(){return age?damage:null},get damage(){return damage}}
}
