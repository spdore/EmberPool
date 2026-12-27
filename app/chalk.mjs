import { Mesh,brass,ivory,finish,norm } from './engine/mesh.mjs'
import { geometry,link,program,quadSource } from './engine/gpu.mjs'

// The close-up is a separate, depth-tested layer in the same HDR buffer.
export function chalkMeshes() {
  const cue=new Mesh(), block=new Mesh()
  const clay=finish(0x2f88cb,.9,0,16)
  const tip=finish(0x593522,.9,0,14)
  const paper=finish(0x153049,.63,0,15)
  cue.cylinder(finish(0xf6c887,.34,0,6),0,-4,0,.193,3.33,.152,64)
  cue.cylinder(ivory,0,-.67,0,.152,.48,.149,64)
  cue.cylinder(brass,0,-.22,0,.153,.03,.153,64)
  cue.cylinder(finish(0x241810,.62),0,-.19,0,.15,.07,.151,64)
  for(let i=0;i<5;i++)
    cue.cylinder(finish(i%2?0x463022:0x5b3b29,.77),0,-.12+i*.016,0,.151,.016,.152,64)
  const dome=[]
  for(let i=0;i<=12;i++){
    const t=i*Math.PI/24
    dome.push([-.04+.042*Math.sin(t),.151*Math.cos(t)])
  }
  cue.turn(tip,0,0,0,dome,64)
  block.box(paper,0,.298,0,.65,.51,.65,.034,4)
  block.box(clay,0,.57,0,.638,.076,.638,.023,3)
  block.box(clay,0,.079,0,.636,.07,.636,.006,2)
  for(let i=0;i<=48;i++)for(let j=0;j<=48;j++) {
    const x=(i/48-.5)*.635,z=(j/48-.5)*.635
    const d=Math.max(0,1-(x*x+z*z)/.21**2)
    const y=.006+.085*d*d+.002*Math.sin(i*252+j*11)
    const k=block.vertex(clay,x,y,z,...norm(-7.71*d*x,-1,-7.71*d*z))
    if(i && j)block.quad(k-50,k-49,k,k-1)
  }
  block.box(clay,0,.025,0,.636,.046,.636,.006,2)
  return {cue,block}
}
const stage=`
uniform vec4 sizeTime;
mat2 turn(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
vec4 overlay(vec3 p){
  float t=sizeTime.z,k=sizeTime.w;
  p.xy=turn(-.49-.055*sin(t*4.))*p.xy+vec2(-2.5,-1.85)*(1.-k);
  return vec4(vec2(-.6,-.18)+p.xy*sizeTime.xy,-.25*p.z,1.);
}`
const vertex=stage+`
layout(location=0)in vec3 position;
layout(location=1)in vec3 normal;
layout(location=2)in vec2 uv;
layout(location=3)in vec4 surface;
layout(location=4)in vec4 params;
uniform int block;
out vec3 N;
out vec2 st;
flat out vec3 color;
flat out float kind;
void main(){
  vec3 p=position;
  N=normal;
  float t=sizeTime.z,f=t*21.991149;
  color=pow(surface.rgb,vec3(2.2));
  kind=params.x;
  st=uv;
  if(block==1){
    mat2 a=turn(-.25+.17*cos(f)),b=turn(.47*sin(f*.53)),c=turn(.13*cos(f));
    p.yz=a*p.yz; N.yz=a*N.yz;
    p.xz=b*p.xz; N.xz=b*N.xz;
    p.xy=c*p.xy; N.xy=c*N.xy;
    p+=vec3(.109*sin(f),-.048+.044*sin(f)*sin(f)+.68*(1.-sizeTime.w),.027*cos(f));
  }else{
    mat2 a=turn(t*5.7);
    p.xz=a*p.xz;
    N.xz=a*N.xz;
  }
  gl_Position=overlay(p);
}`
const fragment=`
uniform vec4 sizeTime;
uniform sampler2D weave,artwork;
uniform highp sampler2DArray fibre;
in vec3 N;
in vec2 st;
flat in vec3 color;
flat in float kind;
out vec4 pixel;
void main(){
  vec3 c=color,n=normalize(N);
  if(kind==6.)c*=texture(fibre,vec3(st.yx*vec2(2.8,.23),2.)).r/.76;
  if(kind==15.){
    if(st.y>.16 && st.y<.79)c=texture(artwork,(vec2(2192.,1370.)+vec2(st.x,(.79-st.y)/.63)*vec2(768.,192.))/vec2(3200.,1600.)).rgb;
    if(min(abs(st.y-.1),abs(st.y-.87))<.017)c=vec3(.62,.37,.105);
  }
  if(kind==14.)c=mix(color,vec3(.035,.26,.47),smoothstep(.18,.78,sizeTime.z));
  if(kind==16.)c*=texture(weave,st*.55).b*1.4;
  float key=max(0.,dot(n,normalize(vec3(1.,4.,5.))));
  float rim=max(0.,dot(n,normalize(vec3(-2.,1.,-2.))));
  pixel=vec4(c*(vec3(.39,.36,.34)+key*vec3(.78,.71,.62)+rim*vec3(.2,.45,.62)),1.);
}`
const dust=stage+quadSource+`
out vec2 st;
void main(){
  float i=float(gl_InstanceID),p=sizeTime.z-.185-mod(i,32.)*.022,f=clamp(p*2.56,0.,1.);
  vec3 pos=vec3(sin(i*51.)*(.12+f*.55)-f*.24,.05-f*f*.85+f*sin(i*8.)*.2,.16+.28*sin(i)*f);
  st=corners[gl_VertexID];
  pos.xy+=st*.007*(1.-f);
  gl_Position=p>0. && p<.39?overlay(pos):vec4(2.,2.,2.,1.);
}`
// Conservative screen bounds for the tilted shaft, powder and chalk.
// Compute in HDR sample coordinates, independently of CSS scale and DPR.
export function chalkBounds(k,width,height,w,h){
  const unit=Math.min(width*.108,height*.18)
  const u=unit*w/width,v=unit*h/height,m=1-k
  const x=Math.max(0,Math.floor(.2*w-u*(2.31+2.5*m)-2))
  const y=Math.max(0,Math.floor(.41*h-v*(3.8+1.85*m)-2))
  const right=Math.min(w,Math.ceil(.2*w+u*(.98-2.14*m)+2))
  const top=Math.min(h,Math.ceil(.41*h+v*(.98-1.17*m)+2))
  return [x,y,right,top]
}
export function chalkAction(gl,gpu) {
  const meshes=chalkMeshes()
  const cue=geometry(gl,meshes.cue),block=geometry(gl,meshes.block)
  const prop=link(gl,program(gl,'巧粉',vertex,fragment),{artwork:9,weave:3,fibre:2})
  const bits=link(gl,program(gl,'粉尘',dust,'in vec2 st;out vec4 pixel;void main(){pixel=vec4(.39,.66,1.,1.-dot(st,st));}'))
  const shape=gl.getUniformLocation(prop,'block')
  const time=gl.getUniformLocation(prop,'sizeTime'),time2=gl.getUniformLocation(bits,'sizeTime')
  return function draw(t,width,height,pixels,damage) {
    if(t<0 || t>1.2)return
    const unit=Math.min(width*.108,height*.18)
    const ease=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x)}
    const k=ease(t/.19)*(1-ease((t-.925)/.275))
    const [x,y,right,top]=chalkBounds(k,width,height,...pixels)
    if(x>=right||y>=top)return false
    damage?.box(x,y,right,top)
    gl.depthMask(true)
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(x,y,right-x,top-y)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.disable(gl.SCISSOR_TEST)
    gl.disable(gl.BLEND)
    gl.disable(gl.CULL_FACE)
    gpu.use(prop)
    gl.uniform4f(time,2*unit/width,2*unit/height,t,k)
    gl.uniform1i(shape,0)
    gpu.draw(prop,cue)
    gl.uniform1i(shape,1)
    gpu.draw(prop,block)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
    gpu.use(bits)
    gl.uniform4f(time2,2*unit/width,2*unit/height,t,k)
    gpu.quad(bits,96)
    return true
  }
}
export {vertex as chalkVertex,fragment as chalkFragment,dust as dustVertex}
