import { fullScreen, program, link } from './engine/gpu.mjs'
import { background, tileVertex, restoreTile, restoreColor } from './engine/retained.mjs'

export function frameSize(width,height,ratio,limit){
  const w=Math.max(1,Math.round(width*ratio)), h=Math.max(1,Math.round(height*ratio))
  return {w,h,samples:2*Math.max(w,h)<=limit?2:1}
}

export function filterTexture(gl,target,ext,level) {
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  if(ext)gl.texParameterf(target,ext.TEXTURE_MAX_ANISOTROPY_EXT,level)
}

// The four taps around the centre only adjust low contrast details. Each
// bilinear centre is the linear average of one 2 x 2 group of HDR samples.
export const resolve=`
out vec4 pixel;
uniform sampler2D source;
uniform vec2 stepSize;
vec3 film(vec3 c){
  const mat3 inputSpace=mat3(.59719,.076,.0284, .35458,.90834,.13383, .04823,.01566,.83777);
  const mat3 outputSpace=mat3(1.60475,-.10208,-.00327, -.53108,1.10813,-.07276, -.07367,-.00605,1.07602);
  vec3 v=inputSpace*(c*1.716667);
  vec3 curved=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.432951)+.238081);
  vec3 rgb=clamp(outputSpace*curved,0.,1.);
  return mix(rgb*12.92,1.055*pow(rgb,vec3(.41666667))-.055,step(.0031308,rgb));
}
void main(){
  vec2 st=gl_FragCoord.xy*stepSize;
  vec2 dx=vec2(stepSize.x,0.),dy=vec2(0.,stepSize.y);
  vec3 c=texture(source,st).rgb;
  vec3 surround=.25*(texture(source,st-dx).rgb+texture(source,st+dx).rgb+
                     texture(source,st-dy).rgb+texture(source,st+dy).rgb);
  vec3 bound=.18*c+.0004, delta=c-surround;
  float edge=length(delta)/(length(c)+length(surround)+.0001);
  c+=clamp(mix(.19,-.12,smoothstep(.06,.28,edge))*delta,-bound,bound);
  float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
  pixel=vec4(film(max(c,0.))+(noise-.5)/255.,1.);
}`

export function queueFrame(gl) {
  const limit=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    ...gl.getParameter(gl.MAX_VIEWPORT_DIMS))
  const floating=!!(gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float'))
  return {limit,floating,
    pass:program(gl,'HDR',fullScreen,resolve),
    partial:program(gl,'HDR tiles',tileVertex,resolve),
    restore:program(gl,'Restore scene',tileVertex,restoreTile),
    color:program(gl,'Restore colour',tileVertex,restoreColor)}
}
export function createFrame(gl,viewport,queued) {
  const canvas=gl.canvas
  const {limit,floating}=queued
  const pass=link(gl,queued.pass,{source:0})
  const partial=link(gl,queued.partial,{source:0})
  const fbo=gl.createFramebuffer()
  const restore=link(gl,queued.restore,{cleanColor:14,cleanDepth:15})
  const colorPass=link(gl,queued.color,{cleanColor:14})
  const base=background(gl,restore,colorPass)
  let target, depth, depthFormat, scale, ratio, hdr, width, height, w, h
  const fences=[null,null]
  let slot=0
  function allocate(n,useFloat,z=gl.DEPTH_COMPONENT32F){
    if(target) gl.deleteTexture(target)
    if(depth) gl.deleteRenderbuffer(depth)
    width=w*n
    height=h*n
    gl.activeTexture(gl.TEXTURE0)
    target=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,target)
    gl.texStorage2D(gl.TEXTURE_2D,1,useFloat?gl.RGBA16F:gl.RGBA8,width,height)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE)
    depth=gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth)
    gl.renderbufferStorage(gl.RENDERBUFFER,z,width,height)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth)
    const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.bindTexture(gl.TEXTURE_2D,null)
    if(ok) {
      scale=n
      hdr=useFloat
      depthFormat=z
    }
    if(!ok && z===gl.DEPTH_COMPONENT32F)return allocate(n,useFloat,gl.DEPTH_COMPONENT24)
    return ok
  }
  function resize() {
    ratio=window.devicePixelRatio||1
    const box=canvas.getBoundingClientRect()
    viewport.width=box.width||innerWidth
    viewport.height=box.height||innerHeight
    const size=frameSize(viewport.width,viewport.height,ratio,limit)
    if(w===size.w && h===size.h)return
    w=canvas.width=size.w
    h=canvas.height=size.h
    if(!allocate(size.samples,floating) && !(floating && allocate(size.samples,false)) && !allocate(1,false))
      throw Error('此设备无法分配当前分辨率的画面缓冲')
    for(const p of [pass,partial]){
      gl.useProgram(p)
      gl.uniform2f(gl.getUniformLocation(p,'stepSize'),1/w,1/h)
    }
    base.resize(width,height,hdr,depthFormat)
  }
  function draw(view,table,cue,paths,animated,stationary){
    if(ratio!==window.devicePixelRatio)resize()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,null)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.viewport(0,0,width,height)
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    if(base.begin(view,table,fbo,cue,paths,animated,stationary))return true
    gl.clearColor(.008,.004,.003,1)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    return false
  }
  function finish(){
    if(!base.tracked)gl.invalidateFramebuffer(gl.FRAMEBUFFER,[gl.DEPTH_ATTACHMENT])
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.disable(gl.CULL_FACE)
    gl.viewport(0,0,w,h)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,target)
    base.present(pass,partial,w,h)
  }
  // The uncapped desktop can queue hundreds of ms without backpressure.
  // Web browsers already pace presentation. Limit desktop to two in flight.
  const marker=new Uint8Array(4)
  function ready(){
    if(gl.isContextLost())return false
    if(!window.desktop)return true
    const buf=fences[slot]
    if(buf) {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER,buf)
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,marker)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null)
    }
    return true
  }
  function submit(){
    if(gl.isContextLost())return
    if(!window.desktop)return gl.flush()
    if(!fences[slot]){
      fences[slot]=gl.createBuffer()
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER,fences[slot])
      gl.bufferData(gl.PIXEL_PACK_BUFFER,4,gl.STREAM_READ)
    }else gl.bindBuffer(gl.PIXEL_PACK_BUFFER,fences[slot])
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,0)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null)
    gl.flush()
    slot=1-slot
  }
  return {draw,finish,ready,submit,resize,viewport,base,
    saveBare:()=>base.saveBare(fbo),
    save:()=>base.save(fbo),
    get scale(){return scale},get hdr(){return hdr},
    get pixels(){return [width,height]},get bytes(){return width*height*(hdr?12:8)}}
}
