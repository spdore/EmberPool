import { fullScreen, frameSource, program, link } from './gpu.mjs'

// Only slow camera frames build pressure. A gap between shots, a paused
// tab or one shader compilation must not change the next camera sweep.
export function orbitBudget(){
  let previous=false, debt=0, fast=0, rest=0, limited=false
  return (changed,ms)=>{
    if(limited){
      // Recover from short-lived contention only between camera sweeps.
      rest=changed?0:rest+ms
      if(changed)fast=ms>0 && ms<8?fast+1:0
      if(rest>150 && fast>=48)limited=false
    }
    if(!changed || !previous || ms<=0 || ms>180){
      previous=changed
      debt=0
      return changed && limited
    }
    // A 60 Hz display can alternate between 16 and 17 ms. Two 33 ms
    // frames or several smaller misses cover the activation threshold.
    debt=Math.max(0,debt+Math.min(34,ms)-18.5)
    if(debt>=23)limited=true
    return limited
  }
}

// Reproject from the current eye directly into the previous lens. Colour
// is display-referred, with logarithmic eye depth in the unused alpha byte.
// The history stores the centred output, so only this frame is jittered.
export function queueOrbit(gl,film){
  return program(gl,'Moving camera',fullScreen,frameSource+film+`
uniform highp sampler2D source, currentDepth, history;
uniform vec4 oldEye, oldRight, oldUp, oldFront, oldLens;
uniform vec2 stepSize,jitter;
out vec4 pixel;
vec3 tap(ivec2 p,ivec2 edge){
  return texelFetch(source,clamp(p,ivec2(0),edge),0).rgb;
}
float encodeDepth(float z){return clamp(.5+log2(max(.012,z))*.075,0.,1.);}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy), edge=textureSize(history,0)-1;
  vec2 uv=gl_FragCoord.xy*stepSize;
  vec3 c=texelFetch(source,p,0).rgb;
  vec3 a=tap(p+ivec2(-1,0),edge), b=tap(p+ivec2(1,0),edge);
  vec3 d=tap(p+ivec2(0,-1),edge), e=tap(p+ivec2(0,1),edge);
  vec3 avg=(a+b+d+e)*.25;
  vec3 bound=.18*c+.0004,delta=c-avg;
  float contrast=length(delta)/(length(c)+length(avg)+.0001);
  // Cover a full pixel on a high-contrast edge even on the first frame
  // after a camera cut. Re-centre the rotated sample before filtering.
  vec2 at=clamp(gl_FragCoord.xy+jitter,vec2(.5),vec2(edge)+.5);
  vec3 centre=textureLod(source,at/vec2(textureSize(source,0)),0.).rgb;
  vec3 spatial=mix(centre,avg,.18);
  float edgeMix=smoothstep(.09,.39,contrast);
  vec3 fresh=film(max(vec3(0.),mix(c+clamp(.26*delta,-bound,bound),spatial,edgeMix)));

  float ndc=texelFetch(currentDepth,p,0).r*2.-1.;
  float z=lens.w/(ndc-lens.z);
  vec2 slope=((uv+jitter*stepSize)*2.-1.-vec2(rightAxis.w,upAxis.w))/lens.xy;
  vec3 q=(eye.xyz-oldEye.xyz)+viewToWorld(vec3(slope,1.))*z;
  float prevZ=dot(q,oldFront.xyz);
  vec2 xy=vec2(dot(q,oldRight.xyz),dot(q,oldUp.xyz));
  vec2 prev=.5+.5*(xy*oldLens.xy/max(.012,prevZ)+vec2(oldRight.w,oldUp.w));
  vec4 cached=textureLod(history,prev,0.);
  // Reject disocclusions, invalid projections, camera cuts and moving
  // silhouettes. Neighbourhood clipping also protects the cue and guides
  // which are blended after the opaque depth has been written.
  vec2 outside=abs(prev-.5)+stepSize*.5;
  float weight=oldEye.w*step(max(outside.x,outside.y),.5)*step(.012,prevZ);
  weight*=1.-smoothstep(.0025,.009,abs(cached.a-encodeDepth(prevZ)));
  vec3 lo=min(c,min(min(a,b),min(d,e))), hi=max(c,max(max(a,b),max(d,e)));
  vec3 extent=(hi-lo)/(.04+c+avg);
  vec3 radius=min(vec3(.28),vec3(.012)+.29*extent);
  vec3 diff=clamp(cached.rgb-fresh,-radius,radius);
  weight*=1.-smoothstep(.09,.38,max(abs(diff.r),max(abs(diff.g),abs(diff.b))));
  float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
  pixel=vec4(fresh+.75*weight*diff+(noise-.5)/255.,encodeDepth(z));
}`)
}

// Four rotated subpixel positions, in eighths of a physical output pixel.
const pattern=[-3,-1, 1,-3, 3,1, -1,3]
export function orbitPass(gl,queued){
  const pass=link(gl,queued,{source:0,currentDepth:11,history:12})
  const locations=['oldEye','oldRight','oldUp','oldFront','oldLens'].map(k=>gl.getUniformLocation(pass,k))
  const step=gl.getUniformLocation(pass,'stepSize')
  const offset=gl.getUniformLocation(pass,'jitter')
  const previous=new Float32Array(20)
  const layers=[]
  let w,h,index=0,disabled=false,valid=false,view,shift,choose=orbitBudget()
  const type=gl.TEXTURE_2D
  function release(){
    for(const entry of layers){
      gl.deleteTexture(entry.texture)
      gl.deleteFramebuffer(entry.fbo)
    }
    layers.length=0
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  }
  function resize(width,height){
    release()
    w=width
    h=height
    index=0
    disabled=valid=false
    choose=orbitBudget()
  }
  function allocate(){
    for(let i=0;i<2;i++){
      const texture=gl.createTexture(),fbo=gl.createFramebuffer()
      layers.push({texture,fbo})
      if(!texture || !fbo)return false
      gl.bindTexture(type,texture)
      gl.texStorage2D(type,1,gl.RGBA8,w,h)
      gl.texParameteri(type,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
      gl.texParameteri(type,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      gl.texParameteri(type,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(type,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,type,texture,0)
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)return false
    }
    gl.bindTexture(type,null)
    return true
  }
  function begin(camera,changed,ms,target){
    if(disabled || !choose(changed,ms)){
      valid=false
      return false
    }
    if(!layers.length && !allocate()){
      disabled=true
      release()
      gl.bindFramebuffer(gl.FRAMEBUFFER,target)
      return false
    }
    view=camera
    previous[3]=+(valid && ms<100 && camera[12]*previous[12]+camera[13]*previous[13]+camera[14]*previous[14]>.93)
    if(!previous[3])index=0
    const i=(index&3)*2
    shift=camera[11]
    camera[7]=pattern[i]/(4*w)
    camera[11]+=pattern[i+1]/(4*h)
    return true
  }
  function resolve(depth,destination){
    const dst=layers[index&1],src=layers[(index&1)^1]
    gl.bindFramebuffer(gl.FRAMEBUFFER,dst.fbo)
    gl.useProgram(pass)
    gl.bindVertexArray(null)
    gl.activeTexture(gl.TEXTURE0+11)
    gl.bindTexture(type,depth)
    gl.activeTexture(gl.TEXTURE0+12)
    gl.bindTexture(type,src.texture)
    gl.uniform2f(step,1/w,1/h)
    gl.uniform2f(offset,pattern[(index&3)*2]/8,pattern[(index&3)*2+1]/8)
    for(let i=0;i<5;i++)gl.uniform4fv(locations[i],previous,i*4,4)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.bindTexture(type,null)
    gl.activeTexture(gl.TEXTURE0+11)
    gl.bindTexture(type,null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,destination)
    gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    previous.set(view.subarray(0,20))
    previous[7]=0
    previous[11]=shift
    valid=true
    index++
  }
  return {resize,begin,resolve,get bytes(){return layers.length*w*h*4}}
}
