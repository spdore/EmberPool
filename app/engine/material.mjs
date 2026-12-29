import { frameSource } from './gpu.mjs'
import { placementShader } from './instances.mjs'
import { bedLighting, lighting } from '../lighting.mjs'

const meshIn=`
layout(location=0)in vec3 position;
layout(location=1)in vec3 normal;
layout(location=2)in vec2 uv;
layout(location=3)in vec4 surface;
layout(location=4)in vec4 parameters;
vec3 linearColor(vec3 c){
  return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));
}
`
export function solidVertex(instanced=false,mirror=false,model=false) {
  return frameSource+meshIn+(instanced?placementShader:'')+`
  out vec3 wp, N, local;
  out vec2 st;
  flat out vec4 pigment, params;
  uniform mat4 transform;
  void main(){
    local=position;
    N=normal;
    st=uv;
    ${instanced?`
      wp=instance(position,N);
      pigment=vec4(linearColor(ink.rgb),ink.a);
      params=finish;`:`
      wp=position;
      pigment=vec4(linearColor(surface.rgb),surface.a);
      params=parameters;`}
    ${mirror?`
      vec2 signs=vec2(1.-float((gl_InstanceID&1)*2),1.-float(gl_InstanceID&2));
      wp.xz*=signs;
      N.xz*=signs;`:''}
    ${model?`
      wp=(transform*vec4(position,1.)).xyz;
      N=mat3(transform)*normal;`:''}
    gl_Position=project(wp);
  }`
}

const vary=`
in vec3 wp,N,local;
in vec2 st;
flat in vec4 pigment,params;
out vec4 pixel;
`
export const shaftShade=frameSource+`
  in vec3 wp;
  out vec4 pixel;
  void main(){
    vec2 axis=butt.xz-tip.xz;
    float along=clamp(dot(wp.xz-tip.xz,axis)/max(1.e-5,dot(axis,axis)),0.,1.);
    vec3 centre=mix(tip.xyz,butt.xyz,along);
    vec2 dist=(wp.xz-centre.xz)/(.008+centre.y*.26);
    pixel=vec4(0.,0.,0.,.42*exp(-centre.y*8.-dot(dist,dist)));
  }`
const cueFade=`
float visibility=butt.w;
vec3 pt=viewSpace(wp);
visibility*=smoothstep(.19,.49,pt.z);
if(visibility<.002)discard;
for(int m=occluders;m!=0;m&=m-1) {
  int j=(floatBitsToInt(float(m&-m))>>23)-127;
  vec3 q=viewSpace(balls[j].xyz);
  if(q.z<=pt.z)continue;
  float k=eye.w>.5?1.:q.z/pt.z;
  float d=length(pt.xy*k-q.xy)/bed.z;
  visibility*=smoothstep(1.04,1.48,d);
}
if(visibility<.002)discard;
opacity=visibility;
`
const inlay=`
  // Fold the shaft's angular coordinate onto the nearest of six inlays.
  float angle=abs(mod(theta+.523598776,1.047197551)-.523598776);
  float taper=clamp((local.z-.529)/.268,0.,1.);
  float edge=angle-.376*taper;
  float aa=max(.0001,.5*fwidth(edge));
  float enabled=smoothstep(.528,.532,local.z);
  float splice=(1.-smoothstep(-aa,aa,edge))*enabled;
  float wire=.021;
  float brass=(1.-smoothstep(max(0.,wire-aa),wire+aa,abs(edge)))*min(1.,wire/aa)*enabled;
  color=mix(color,vec3(.12,.032,.012)*(.3+grain),splice);
  color=mix(color,vec3(.89,.56,.20),brass);
  metal=mix(metal,.78,brass);
`
const localLights=`
  if(kind==1 || kind==2){
    float counter=exp(-6.*abs(wp.y-.204)-12.*abs(wp.z+3.57))*max(.0,n.z+.14);
    float booth=mod(wp.z+2.635,1.59)-.795;
    float candle=exp(-6.*length(vec3(abs(wp.x)-3.62,wp.y-.124,booth)));
    float edge=exp(-5.*abs(wp.y+.08)-4.*abs(wp.z+3.02));
    rgb+=vec3(1.,.47,.127)*(counter*4.8+candle*11.+.54*edge)*color;
    rgb+=vec3(.22,.065,.014)*candle*max(.0,n.y);
  }
`
export function surfaceShader(kind) {
  const felt=kind==='rails'||kind==='bed'
  const symbol='#define '+kind.toUpperCase()+'\n'
  return symbol+frameSource+vary+`
  uniform sampler2D timber, weave, leather, baked;
  uniform highp sampler2DArray fibre;
  #ifdef CUE
    uniform int occluders;
  #endif
  `+(felt?bedLighting:lighting)+`
  void main(){
    int kind=int(params.x);
    float opacity=1.;
    ${kind==='cue'?cueFade:''}
    vec3 color=pigment.rgb;
    float rough=pigment.a,metal=params.y/255.;
    if(kind==7 || kind==17){
      pixel=vec4(color*max(1.,params.w),1.);
      return;
    }
    vec3 n=normalize(N);
    vec2 coord;
    #ifdef CUE
      float theta=atan(local.y,local.x);
      coord=vec2(local.z*1.14,theta*.02864789);
      if(kind==14)color=mix(vec3(.0976,.0356,.0203),vec3(.0307,.2345,.4125),tip.w);
    #else
      coord=params.w>.5?vec2(wp.z+wp.y*.36,wp.x+wp.y):vec2(wp.x+wp.y*.47,wp.z+wp.y);
    #endif
    coord*=params.z/48.;
    vec3 relief=vec3(.5);
    float gain=0.;
    ${felt?`
      float grain=texture(fibre,vec3(coord,0.),-.32).r;
      relief=texture(weave,coord*2.53,-.24).rgb;
      color*=grain/.68*(.887+.16*relief.b);
      gain=1.28;`:`
      if(kind==1 || kind==4){
        vec4 wood=texture(timber,coord,-.32);
        relief=wood.rgb;
        color*=pow(wood.a/.68,1.43);
        gain=.36;
      }else if(kind==2 || kind==3){
        float grain=texture(fibre,vec3(coord,1.),-.32).r;
        relief=texture(leather,coord*(kind==2?1.7:1.),-.24).rgb;
        gain=kind==2?1.46:.64;
        color*=grain/.68;
      }
      #ifdef CUE
        if(kind==6){
          float grain=texture(fibre,vec3(coord,2.),-.32).r;
          relief=texture(timber,coord,-.24).rgb;
          gain=.44;
          color*=grain/.78;
          ${inlay}
        }
      #endif
      if(gain>0.)rough=clamp(rough+(relief.b-(kind==2?.5:.42))*.52,.11,.98);
    `}
    #ifdef BED
      n=normalize(vec3((relief.r-.5)*1.28,1.,(relief.g-.5)*1.28));
    #elif defined(FLOOR)
      n=normalize(n+vec3((relief.r-.5)*.36,0.,(relief.g-.5)*.36));
    #else
      if(gain>0.) {
        vec3 px=dFdx(wp),py=dFdy(wp);
        vec2 sx=dFdx(coord),sy=dFdy(coord);
        vec3 ax=cross(py,n),ay=cross(n,px);
        vec3 tx=ax*sx.x+ay*sy.x,ty=ax*sx.y+ay*sy.y;
        float inv=inversesqrt(max(max(dot(tx,tx),dot(ty,ty)),1.e-20));
        n=normalize(n+gain*inv*((relief.r-.5)*tx+(relief.g-.5)*ty));
      }
    #endif
    ${felt?'vec3 rgb=cloth(wp,n,color,relief);':'vec3 rgb=shade(wp,n,towardsEye(wp),color,rough,metal);'}
    #ifdef LOUNGE
      ${localLights}
    #endif
    #ifdef GLASS
      float f=1.-abs(dot(n,towardsEye(wp)));
      rgb+=vec3(.22,.14,.067)*f*f;
      opacity=.28+.36*f*f;
    #endif
    pixel=vec4(rgb,opacity);
  }`
}
export const posterShader=frameSource+vary+`
  uniform sampler2D artwork;
  void main(){
    int k=int(params.x)-8;
    vec2 p=vec2(st.x,1.-st.y),uv;
    if(k==4)uv=vec2(16.,1072.)+p*vec2(2048.,512.);
    else if(k==5)uv=vec2(2192.,1168.)+p*vec2(768.,128.);
    else uv=vec2(16.+float(k)*800.,16.)+p*vec2(768.,1024.);
    vec4 texel=texture(artwork,uv/vec2(3200.,1600.),front.w);
    if(texel.a<.035)discard;
    pixel=vec4(pigment.rgb*texel.rgb,texel.a);
  }
`
export const bottleVertex=frameSource+meshIn+placementShader+`
  out vec3 tint,cap,N,V;
  out vec4 wrap;
  out float warm;
  flat out float footprintScale;
  void main(){
    footprintScale=exp2(front.w);
    float glass=mod(finish.x,4.);
    tint=glass<.5?vec3(.45,.074,.008):glass<1.5?vec3(.016,.124,.063):glass<2.5?vec3(.084,.006,.009):vec3(.68,.224,.016);
    cap=finish.x<3.5?vec3(.46,.21,.048):finish.x<7.5?vec3(.32,.017,.005):vec3(.026,.012,.008);
    float h=uv.y;
    if(h>.5 && h<.8) h+=size.z-.62;
    wrap=vec4(uv.x,h,mod(finish.w,4.),floor(finish.w*.25));
    mat2 rot=mat2(base.w,size.w,-size.w,base.w);
    vec2 radial=rot*position.xz;
    float radius=uv.y<.69?size.x:.04;
    vec3 p=base.xyz+vec3(radial.x*radius,h*size.y,radial.y*radius);
    vec2 nx=rot*normal.xz;
    N=normalize(vec3(nx.x,normal.y*radius/size.y,nx.y));
    V=eye.xyz-p;
    vec3 dist=p-vec3(clamp(floor(p.x/2.5+.5),-1.,1.)*2.5,1.31,-4.041);
    warm=1./(.38+dot(dist,dist));
    gl_Position=project(p);
  }
`
