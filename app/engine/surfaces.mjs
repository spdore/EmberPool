import { program, fullScreen, link } from './gpu.mjs'
import { filterTexture } from '../clarity.mjs'
import { artwork, numbers, labels, scratches } from './paint.mjs'

export const units={timber:1,fibre:2,weave:3,leather:4,resin:5,studio:6,baked:7,labels:8,artwork:9,digits:10}
const noiseSource=`
in vec2 st;
uniform sampler2D noiseField;
const float pi=3.14159265;
vec4 noiseAt(vec2 p,vec2 f) {
  vec2 uv=p*f;
  vec2 part=fract(uv);
  vec2 t=part*part*(3.-2.*part);
  return (textureLod(noiseField,(floor(uv)+t+.5)/1024.,0.)-.5)*3.38;
}
`
const grainSource=noiseSource+`
layout(location=0)out float linenPlane;
layout(location=1)out float plasterPlane;
layout(location=2)out float ashPlane;
vec3 textiles(vec2 p){
  vec2 q=p*2048.;
  vec4 high=noiseAt(p,vec2(2048.));
  float linen=177.+noiseAt(p,vec2(7.)).r*3.+noiseAt(p,vec2(128.)).b*3.+noiseAt(p,vec2(500.)).r*4.+high.a*9.
    +cos((q.x+q.y)*pi*.5)*5.+sin((q.x-q.y)*pi*.5)*4.;
  // Bake the broad nap into the 2K cloth before mip generation. This
  // preserves both scales of weave without a third anisotropic lookup.
  vec2 threads=p*352.;
  float nap=noiseAt(p,vec2(282.,352.)).a;
  float twill=cos((threads.x+threads.y)*pi*.5)*sin((threads.x-threads.y)*pi*.25);
  linen*=1.+.014*nap+.012*twill;
  float plaster=148.+noiseAt(p,vec2(6.)).a*9.+noiseAt(p,vec2(24.)).b*6.+noiseAt(p,vec2(200.)).g*6.+noiseAt(p,vec2(900.)).g*9.+high.r*8.;
  float ash=.64*noiseAt(p,vec2(12.,350.)).a+.25*noiseAt(p,vec2(57.,922.)).b+.32*noiseAt(p,vec2(6.,36.)).r;
  float sweep=cos((q.y+11.*noiseAt(p,vec2(3.,9.)).b)*pi/53.)+.4*noiseAt(p,vec2(12.,48.)).g;
  ash=195.+12.*ash-22.*max(0.,sweep-.73)-24.*max(0.,noiseAt(p,vec2(320.,1600.)).b-1.28)+6.*noiseAt(p,vec2(305.,756.)).r;
  return vec3(linen,plaster,ash)/255.;
}
void main(){
  vec3 grain=textiles(st);
  linenPlane=grain.r;
  plasterPlane=grain.g;
  ashPlane=grain.b;
}`

export const buildSource=noiseSource+`
uniform sampler2D scars;
uniform int layer;
out vec4 material;
vec2 walnut(vec2 p) {
  float knot=noiseAt(p,vec2(5.,8.)).r*21.+noiseAt(p,vec2(12.,36.)).g*4.+noiseAt(p,vec2(40.,56.)).b*1.7;
  float line=noiseAt(p,vec2(22.,500.)).r+.6*noiseAt(p,vec2(60.,1450.)).a;
  float pores=max(0.,noiseAt(p,vec2(320.,1600.)).b-1.12);
  float vessel=max(0.,cos((p.y*2048.+knot)*pi/9.)+line*.23-.64);
  float scratches=textureLod(scars,p,0.).r;
  float grain=line*.16-pores*.5-vessel*.76-scratches*.93+noiseAt(p,vec2(960.,1780.)).g*.045;
  float rough=.39+.13*vessel+.09*pores+.12*scratches+.045*noiseAt(p,vec2(19.,29.)).g+.035*line;
  return vec2(grain,rough);
}
float oak(vec2 p){
  float bends=noiseAt(p,vec2(4.,10.)).g*15.+noiseAt(p,vec2(9.,45.)).b*4.+noiseAt(p,vec2(26.,113.)).r*1.8;
  float groove=sin((p.y*2048.+bends)*2.*pi/37.);
  float wood=147.+14.*noiseAt(p,vec2(7.,24.)).a+13.*noiseAt(p,vec2(8.,100.)).g
    +13.*noiseAt(p,vec2(17.,440.)).r+10.*noiseAt(p,vec2(60.,1200.)).a+noiseAt(p,vec2(740.,2048.)).g*5.;
  return (wood-24.*exp(-16.*(groove+.3)*(groove+.3))+11.*groove)/255.;
}
vec2 heightPair(vec2 p){
  if(layer==1)return walnut(p);
  vec2 q=p*1024.;
  float nap=noiseAt(p,vec2(820.,1024.)).a;
  if(layer==3){
    float strands=cos((q.x+q.y)*pi*.5)*sin((q.x-q.y)*pi*.25);
    float wool=.18*strands+.16*nap+.18*noiseAt(p,vec2(260.,440.)).r+.065*noiseAt(p,vec2(48.,68.)).g;
    return vec2(wool,.72+.064*nap+.06*strands);
  }
  if(layer==4){
    vec2 cell=p*76.;
    vec2 ip=floor(cell), f=fract(cell);
    float h1=3.,h2=3.;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
      vec2 offset=vec2(i,j);
      vec2 d=offset+textureLod(noiseField,(ip+offset+.5)/1024.,0.).rg-f;
      float dist=dot(d,d);
      h2=min(h2,max(h1,dist));
      h1=min(h1,dist);
    }
    float line=1.-smoothstep(.0,.12,sqrt(h2)-sqrt(h1));
    return vec2(-.63*line+.07*nap,.47+.05*nap+.18*sqrt(h1));
  }
  float wear=.14*noiseAt(p,vec2(34.,41.)).r+.06*noiseAt(p,vec2(440.,570.)).a+.02*noiseAt(p,vec2(940.,850.)).b;
  float scratch=textureLod(scars,p,0.).g;
  return vec2(wear*.24-scratch*.39,.27+wear*.145+.42*scratch);
}
void main(){
  // Two UNORM8 channels store signed height in [-4,4] with enough
  // precision to form the final 8-bit normal, even without float targets.
  vec2 field=heightPair(st);
  float h=255.*(.5+field.x*.125);
  material=vec4(floor(h)/255.,fract(h),field.y,layer==1?oak(st):1.);
}`

// Evaluate each procedural height just once. Neighbour differences use
// the same wrapped texels on either side of a tile seam.
const normals=`
in vec2 st;
uniform sampler2D heights;
uniform float gain;
out vec4 material;
void main(){
  vec2 dx=textureOffset(heights,st,ivec2(-1,0)).rg-textureOffset(heights,st,ivec2(1,0)).rg;
  vec2 dy=textureOffset(heights,st,ivec2(0,1)).rg-textureOffset(heights,st,ivec2(0,-1)).rg;
  vec2 decode=vec2(8.,8./255.);
  material=vec4(.5+gain*vec2(dot(dx,decode),dot(dy,decode)),texture(heights,st).ba);
}`

export function queueSurfaces(gl) {
  const ext=gl.getExtension('EXT_texture_filter_anisotropic')
  const aniso=ext?gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT):1
  const grains=program(gl,'织物纹理',fullScreen,grainSource)
  const build=program(gl,'材质生成',fullScreen,buildSource)
  const relief=program(gl,'材质法线',fullScreen,normals)
  return {ext,aniso,grains,build,relief}
}
export function loadSurfaces(gl,{ext,aniso,grains,build,relief}) {
  const target=gl.TEXTURE_2D
  const maps={}
  function bind(unit,kind=target) {
    gl.activeTexture(gl.TEXTURE0+unit)
    const tex=gl.createTexture()
    gl.bindTexture(kind,tex)
    return tex
  }
  function complete(name,texture,width,height,bytes=4,kind=target) {
    gl.generateMipmap(kind)
    filterTexture(gl,kind,ext,aniso)
    maps[name]={texture,width,height,bytes:Math.ceil(width*height*bytes*4/3)}
  }
  function upload(name,img,format=gl.SRGB8_ALPHA8,flip=false) {
    const tex=bind(units[name])
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,flip)
    const single=format===gl.R8
    gl.texImage2D(target,0,format,single?gl.RED:gl.RGBA,gl.UNSIGNED_BYTE,img)
    complete(name,tex,img.width,img.height,single?1:4)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false)
    if(img instanceof HTMLCanvasElement)img.width=img.height=1
  }
  const noise=bind(11)
  const data=new Uint32Array(1024*1024)
  let s=4521
  for(let i=0;i<data.length;i++){
    s^=s<<13
    s^=s>>>17
    s^=s<<5
    data[i]=s
  }
  gl.texImage2D(target,0,gl.RGBA8,1024,1024,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(data.buffer))
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  const mask=bind(12)
  const scar=scratches()
  gl.texImage2D(target,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,scar)
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  scar.width=scar.height=1
  const fbo=gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
  gl.disable(gl.DEPTH_TEST)
  gl.disable(gl.BLEND)
  gl.disable(gl.CULL_FACE)
  gl.disable(gl.DITHER)
  const scratch=bind(13)
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
  gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
  const fields=link(gl,grains,{noiseField:11})
  const gradient=link(gl,relief,{heights:13})
  const gain=gl.getUniformLocation(gradient,'gain')
  const id=link(gl,build,{noiseField:11,scars:12})
  const layer=gl.getUniformLocation(id,'layer')
  let scratchSize=0
  // Each material uses one of the three 2048² grain fields. Keep the
  // sampler and noise source shared, but fetch only one byte per texel.
  const array=gl.TEXTURE_2D_ARRAY,planes=bind(units.fibre,array)
  gl.texStorage3D(array,12,gl.R8,2048,2048,3)
  const slots=[gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1,gl.COLOR_ATTACHMENT2]
  for(let i=0;i<3;i++)gl.framebufferTextureLayer(gl.FRAMEBUFFER,slots[i],planes,0,i)
  gl.drawBuffers(slots)
  gl.viewport(0,0,2048,2048)
  gl.useProgram(fields)
  gl.drawArrays(gl.TRIANGLES,0,3)
  gl.drawBuffers([gl.COLOR_ATTACHMENT0])
  for(const slot of slots)gl.framebufferTextureLayer(gl.FRAMEBUFFER,slot,null,0,0)
  complete('fibre',planes,2048,2048,3,array)
  for(const [name,magnitude] of [['timber',.39],['weave',.82],['leather',.47],['resin',.8]]) {
    const size=units[name]<3?2048:1024
    if(scratchSize!==size){
      gl.activeTexture(gl.TEXTURE0+13)
      gl.texImage2D(target,0,gl.RGBA8,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
      scratchSize=size
    }
    const texture=bind(units[name])
    gl.texStorage2D(target,1+Math.log2(size),gl.RGBA8,size,size)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,target,scratch,0)
    gl.viewport(0,0,size,size)
    gl.useProgram(id)
    gl.uniform1i(layer,units[name])
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,target,texture,0)
    gl.useProgram(gradient)
    gl.uniform1f(gain,.498*magnitude)
    gl.drawArrays(gl.TRIANGLES,0,3)
    complete(name,texture,size,size)
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  gl.deleteFramebuffer(fbo)
  gl.deleteTexture(noise)
  gl.deleteTexture(mask)
  gl.deleteTexture(scratch)
  gl.deleteProgram(fields)
  gl.deleteProgram(gradient)
  gl.deleteProgram(id)
  // Bottle labels cover every pixel with opaque ink. Upload the original
  // bytes directly, avoiding a cross-adapter canvas conversion to sRGB.
  const print=labels(),w=print.width,h=print.height
  const ink=print.getContext('2d').getImageData(0,0,w,h)
  const bottles=bind(units.labels)
  gl.texImage2D(target,0,gl.SRGB8_ALPHA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(ink.data.buffer))
  complete('labels',bottles,w,h)
  print.width=print.height=1
  upload('artwork',artwork())
  upload('digits',numbers(),gl.R8)
  return light=>{
    upload('baked',light,gl.RGBA8,true)
    return {maps,aniso}
  }
}
