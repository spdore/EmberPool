import { frameSource,quadSource } from './gpu.mjs'
import { lighting } from '../lighting.mjs'

const pool=[0xfff4d8,0xffb603,0x184bbc,0xcb1115,0x602393,0xf7640b,0x085037,0x80152a,0x100f13]
const snooker=[0xfff9e9,0xce0911,0xffcf06,0x098440,0x82431e,0x116bcc,0xff839e,0x09090b]
export function linearColor(rgb){
  return [16,8,0].map(shift=>{
    const c=((rgb>>shift)&255)/255
    return c<.04045?c/12.92:((c+.055)/1.055)**2.4
  })
}
function roll(q,x,y,z,angle){
  const len=Math.sqrt(x*x+y*y+z*z)
  if(!len)return
  const k=Math.sin(angle*len*.5)/len,w=Math.cos(angle*len*.5)
  x*=k
  y*=k
  z*=k
  const a=q[0],b=q[1],c=q[2],d=q[3]
  q[0]=w*a+x*d+y*c-z*b
  q[1]=w*b+y*d+z*a-x*c
  q[2]=w*c+z*d+x*b-y*a
  q[3]=w*d-x*a-y*b-z*c
}
export function addBalls(g) {
  for (const b of g.b) {
    const q=new Float64Array([0,0,0,1])
    roll(q,0,0,1,(b.id%5)*.29-.6)
    roll(q,0,1,0,(b.id*2.4)%1.54-.74)
    roll(q,1,0,0,-.72+(b.id%4)*.11)
    const color=g.t.sn?snooker[b.n]:pool[b.n>8?b.n-8:b.n]
    b.view={q,drop:0,color:linearColor(color)}
    b.visual=(v,dt)=>roll(q,v.rz,v.spin,-v.rx,dt/g.t.r)
  }
}
export function ballData(g,delta,data) {
  const r=g.t.r
  for(const b of g.b) {
    const v=b.view, i=40+4*b.id
    const d=v.drop=b.off?Math.min(1,v.drop+delta*5):0
    data[i]=b.x
    data[i+1]=r-.067*d*d
    data[i+2]=b.z
    data[i+3]=r*(1-d*d*d)
    data.set(v.color,i+88)
    data[i+91]=g.t.sn?0:b.n
    data.set(v.q,i+176)
  }
}

// Tangents in each projected axis give an exact bounding rectangle.
// Reconstruct the visible hemisphere in camera-relative coordinates to avoid
// subtracting two large, almost equal squared distances at long range.
export const ballVertex=frameSource+quadSource+`
flat out int idx;
flat out vec3 centre;
flat out int neighbours;
out vec2 slope;
void main(){
  idx=gl_InstanceID;
  vec4 ball=balls[idx];
  centre=viewSpace(ball.xyz);
  float r=ball.w,d=centre.z;
  if(r<.00001 || d<=r || (int(state.z)&(1<<idx))!=0){gl_Position=vec4(2.,2.,2.,1.);return;}
  // Bound the contact-lighting loop once per quad. A surface point is
  // within one radius of the centre, and (sqrt(30)+1)^2 < 42.
  neighbours=0;
  for(int i=0;i<int(state.x);i++){
    vec3 delta=balls[i].xyz-ball.xyz;
    if(i!=idx && balls[i].w>=.001 && dot(delta,delta)<42.*bed.z*bed.z){
      neighbours|=1<<i;
    }
  }
  vec2 corner=corners[gl_VertexID];
  if(eye.w>.5)slope=centre.xy+r*corner;
  else {
    float a=d*d-r*r;
    slope=(centre.xy*d+corner*r*sqrt(centre.xy*centre.xy+a))/a;
  }
  gl_Position=vec4(slope*lens.xy+vec2(rightAxis.w,upAxis.w),0.,1.);
}`

export const ballShader=frameSource+lighting+`
flat in int idx;
flat in vec3 centre;
flat in int neighbours;
in vec2 slope;
uniform sampler2D resin,digits;
out vec4 pixel;
vec3 localNormal(vec3 n,vec4 rotation){
  vec3 q=-rotation.xyz;
  return n+2.*cross(q,cross(q,n)+rotation.w*n);
}
void main(){
  vec4 ball=balls[idx];
  vec3 sight=normalize(vec3(slope*(1.-eye.w),1.));
  vec3 delta=vec3(slope*mix(centre.z,1.,eye.w)-centre.xy,0.);
  vec3 closest=delta-sight*dot(delta,sight);
  float h2=ball.w*ball.w-dot(closest,closest);
  // Helper lanes just outside the sphere still supply derivatives to
  // neighbouring fragments. Keep them finite through all texture lookups.
  vec3 offset=closest-sight*sqrt(max(h2,0.));
  float depth=centre.z+offset.z;
  gl_FragDepth=.5+.5*(depth*lens.z+lens.w)/mix(depth,1.,eye.w);
  vec3 normal=viewToWorld(offset/ball.w);
  vec3 pos=ball.xyz+normal*ball.w;
  vec3 p=localNormal(normal,spins[idx]);
  float lat=asin(clamp(p.y,-1.,1.));
  vec2 uv=vec2(atan(p.x,p.z),lat)*.318309886+.5;
  vec2 du=dFdx(uv),dv=dFdy(uv);
  du.x-=2.*round(du.x*.5);
  dv.x-=2.*round(dv.x*.5);
  vec3 wear=textureGrad(resin,uv,du,dv).rgb;
  vec3 color=dyes[idx].rgb;
  float number=dyes[idx].w;
  if(number>.5){
    float w=max(.00001,.5*fwidth(p.y));
    if(number>8.5)color=mix(color,vec3(1.,.913,.731),smoothstep(.60876-w,.60876+w,abs(p.y)));
    // Opposite spherical caps, with the type facing out on both sides.
    // Differentiate before clipping to the atlas cell: constant UVs outside
    // a badge can produce a degenerate anisotropic footprint.
    float aa=max(.0001,.5*fwidth(p.z));
    float badge=smoothstep(.89157-aa,.89157+aa,abs(p.z));
    vec2 text=vec2(p.x*sign(p.z),-p.y)*.9+.5;
    float footprint=.209*exp2(front.w);
    vec2 dx=dFdx(text)*footprint,dy=dFdy(text)*footprint;
    if(badge>0.){
      vec2 cell=vec2(mod(number-1.,4.),floor((number-1.)*.25));
      float ink=textureGrad(digits,(cell+clamp(text,.01,.99))*.25,dx,dy).r;
      vec3 ivory=mix(vec3(.0036),vec3(1.,.939,.799),ink);
      color=mix(color,ivory,badge);
    }
  }
  // Normal variation over an internal pixel at the middle of the ball.
  // Filter reflected lights at this scale as the ball recedes.
  float spread=abs(dFdy(slope.y))*mix(centre.z,1.,eye.w)/ball.w;
  if(h2<=0.)discard;
  color*=.989+.034*wear.b;
  float rough=clamp(.065+wear.b*.175,.068,.31);
  vec3 n=normalize(normal+viewToWorld(vec3((wear.rg-.5)*.044,0.)));
  vec3 v=-viewToWorld(sight);
  float filteredRough=sqrt(sqrt(square(square(rough))+min(.012,spread*spread/12.)));
  vec3 lit=shade(pos,n,v,color,filteredRough,.018);
  // Warm bounce from the shades, cooler reflected cloth below the equator.
  lit+=color*(vec3(.16,.18,.155)+max(0.,-n.y)*vec3(.044,.117,.104));
  vec3 reflection=reflect(-v,n);
  float lod=max(rough*9.-.42,log2(max(1.,512.*spread)));
  vec3 lamp=textureLod(studio,reflection,min(6.,lod)).rgb;
  lamp=mix(lamp,theme.rgb*.68,1.-smoothstep(-.15,.01,reflection.y));
  float ao=0.;
  vec3 bleed=vec3(0.);
  // The room probe cannot contain moving balls. Reuse the contact
  // neighbourhood to trace one short reflection on close, glossy shots.
  float detail=1.-smoothstep(.025,.084,spread);
  float nearest=6.,coverage=0.;
  int reflected=-1;
  vec3 hitNormal=vec3(0.);
  // Only visit the occupied slots, in the same order as the original
  // sum. A single bit through slot 21 is an exact power of two in highp.
  // Its unbiased exponent gives the index even on GLSL ES 3.00.
  for(int m=neighbours;m!=0;m&=m-1){
    int i=(floatBitsToInt(float(m&-m))>>23)-127;
    vec3 other=(balls[i].xyz-pos)/bed.z;
    float dist=dot(other,other);
    float cosine=dot(other,n);
    if(dist>30. || balls[i].w<.001 || cosine<=0.)continue;
    ao+=cosine*exp(-dist*1.08);
    bleed+=cosine*dyes[i].rgb*exp(-dist*.44)*.047;
    if(detail>0.){
      float along=dot(other,reflection);
      float radius=balls[i].w/bed.z;
      float discriminant=radius*radius-dist+along*along;
      float blur=(spread+1.5*rough*rough)*along;
      if(along>0. && discriminant> -blur){
        float hit=along-sqrt(max(0.,discriminant));
        if(hit<nearest){
          nearest=hit;
          reflected=i;
          hitNormal=(hit*reflection-other)/radius;
          coverage=smoothstep(-blur,blur,discriminant)*(1.-smoothstep(16.,30.,dist));
        }
      }
    }
  }
  if(reflected>=0){
    vec4 dye=dyes[reflected];
    if(dye.w>8.5){
      float band=abs(localNormal(hitNormal,spins[reflected]).y);
      dye.rgb=mix(dye.rgb,vec3(1.,.913,.731),smoothstep(.55,.67,band));
    }
    vec3 bounce=dye.rgb*(.38+.72*max(0.,hitNormal.y));
    lamp=mix(lamp,bounce,detail*coverage);
  }
  lit=(lit+bleed+theme.rgb*max(0.,-n.y)*.165)*max(.43,1.-ao*1.49);
  float fresnel=.069+.73*pow5(1.-clamp(dot(v,n),0.,1.));
  lit=mix(lit,lamp,fresnel)*(.56+.44*smoothstep(.0,.41,pos.y/bed.z));
  pixel=vec4(lit,1.);
}`

export const contactVertex=frameSource+quadSource+`
out vec2 local,offset;
void main(){
  vec4 b=balls[gl_InstanceID];
  local=3.3*corners[gl_VertexID];
  offset=b.xz/(1.46-bed.z);
  vec2 p=b.xz+local*bed.z;
  bool skip=(int(state.z)&(1<<gl_InstanceID))!=0;
  gl_Position=skip||b.w<bed.z*.99999?vec4(2.,2.,2.,1.):project(vec3(p.x,.00015,p.y));
}`
export const contactShader=`
in vec2 local,offset;
out vec4 pixel;
void main(){
  vec2 p=local-offset, d=vec2(0.,.55);
  float shade=exp(-dot(p,p)*1.12)+exp(-dot(p+d,p+d)*1.12)+exp(-dot(p-d,p-d)*1.12);
  float h=dot(local,local);
  float ao=(1.-.85*exp(-h*2.45))*(1.-.28*exp(-h*.46))*(1.-.245*shade);
  pixel=vec4(.001,.0006,.0003,(1.-ao)*(1.-smoothstep(7.,10.8,h)));
}`
