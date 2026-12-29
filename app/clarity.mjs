import { fullScreen, program, link } from './engine/gpu.mjs'
import { background, tileVertex, restoreTile, restoreColor } from './engine/retained.mjs'
import { renderMeter } from './engine/meter.mjs'
import { orbitPass,queueOrbit } from './engine/orbit.mjs'

export function frameSize(width,height,ratio,limit){
  const w=Math.max(1,Math.round(width*ratio)), h=Math.max(1,Math.round(height*ratio))
  return {w,h,samples:2*Math.max(w,h)<=limit?2:1}
}

export function filterTexture(gl,target,ext,level) {
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  if(ext)gl.texParameterf(target,ext.TEXTURE_MAX_ANISOTROPY_EXT,level)
}

// Both antialiasing paths share the original HDR transfer function.
const film=`
vec3 film(vec3 c){
  const mat3 inputSpace=mat3(.59719,.076,.0284, .35458,.90834,.13383, .04823,.01566,.83777);
  const mat3 outputSpace=mat3(1.60475,-.10208,-.00327, -.53108,1.10813,-.07276, -.07367,-.00605,1.07602);
  vec3 v=inputSpace*(c*1.716667);
  vec3 curved=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.432951)+.238081);
  vec3 rgb=clamp(outputSpace*curved,0.,1.);
  return mix(rgb*12.92,1.055*pow(rgb,vec3(.41666667))-.055,step(.0031308,rgb));
}`
export const resolve=film+`
out vec4 pixel;
uniform sampler2D source;
uniform vec2 stepSize;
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
    orbit:queueOrbit(gl,film),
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
  const orbit=orbitPass(gl,queued.orbit)
  let temporal=false
  const meter=renderMeter(gl)
  let target, depth, depthFormat, scale, ratio, hdr, width, height, w, h
  const fences=[null,null]
  let slot=0
  function allocate(n,useFloat,z=gl.DEPTH_COMPONENT32F){
    if(target) gl.deleteTexture(target)
    if(depth) gl.deleteTexture(depth)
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
    depth=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,depth)
    gl.texStorage2D(gl.TEXTURE_2D,1,z,width,height)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0)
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
    meter.stop()
    w=canvas.width=size.w
    h=canvas.height=size.h
    if(!allocate(size.samples,floating) && !(floating && allocate(size.samples,false)) && !allocate(1,false))
      throw Error('此设备无法分配当前分辨率的画面缓冲')
    for(const p of [pass,partial]){
      gl.useProgram(p)
      gl.uniform2f(gl.getUniformLocation(p,'stepSize'),1/w,1/h)
    }
    base.resize(width,height,hdr,depthFormat)
    temporal=false
    orbit.resize(w,h)
  }
  function draw(view,table,cue,paths,animated,stationary,elapsed){
    if(ratio!==window.devicePixelRatio)resize()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,null)
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.viewport(0,0,width,height)
    // The retained target contains only one physical sample plane after
    // motion. Rebuild all four planes before any cache capture or repeat.
    const reused=base.begin(view,table,fbo,cue,paths,animated,stationary,!!meter.output,temporal)
    temporal=scale===2 && orbit.begin(view,base.cameraChanged && elapsed>0 && !view[3],elapsed,fbo)
    if(reused)return true
    if(temporal){
      // Keep lettering at the same texture footprint as a 2x2 grid.
      view[15]=-1
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
      gl.viewport(0,0,w,h)
    }
    gl.clearColor(.008,.004,.003,1)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    return false
  }
  function finish(){
    if(!temporal && !base.tracked)gl.invalidateFramebuffer(gl.FRAMEBUFFER,[gl.DEPTH_ATTACHMENT])
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.disable(gl.CULL_FACE)
    gl.viewport(0,0,w,h)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,target)
    if(temporal)orbit.resolve(depth,meter.output)
    else base.present(pass,partial,w,h,meter.output)
  }
  // Avoid reading back the swap image after presenting a retained frame.
  // That read can leave Electron's compositor with an empty surface.
  // Keep at most two unretired submissions and never block the UI thread.
  function ready(){
    if(gl.isContextLost())return false
    if(!window.desktop)return true
    const sync=fences[slot]
    if(sync) {
      if(gl.clientWaitSync(sync,0,0)===gl.TIMEOUT_EXPIRED)return false
      gl.deleteSync(sync)
      fences[slot]=null
    }
    return true
  }
  function submit(){
    if(gl.isContextLost())return
    if(!window.desktop)return gl.flush()
    fences[slot]=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    gl.flush()
    slot=1-slot
  }
  return {draw,finish,ready,submit,resize,viewport,base,meter,
    saveBare:()=>base.saveBare(fbo),
    save:()=>base.save(fbo),
    get scale(){return scale},get hdr(){return hdr},
    shade(){
      const box=base.damage.shade()
      if(!temporal || scale===1)return box
      const [x,y,dx,dy]=box
      return [x>>1,y>>1,Math.ceil((dx+1)*.5),Math.ceil((dy+1)*.5)]
    },
    get pixels(){return temporal?[w,h]:[width,height]},get bytes(){return width*height*(hdr?12:8)+orbit.bytes}}
}
