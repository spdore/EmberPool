// World-space irradiance and a GGX highlight for the fixed lights in the room.
export const lighting=`
uniform samplerCube studio;
float pow5(float t){float u=t*t;return u*u*t;}
float square(float x){return x*x;}
vec3 shadeLamp(vec3 n, vec3 v, vec3 f0, float alpha, vec3 l, vec3 energy, inout vec3 diff) {
  float nl=max(0.,dot(n,l));
  diff+=nl*energy;
  vec3 h=normalize(l+v);
  float nh=max(0.,dot(n,h)),nv=max(.05,dot(n,v));
  float a2=alpha*alpha;
  float d=nh*nh*(a2-1.)+1.;
  float vis=nl*(nv*(1.-alpha)+alpha)+nv*(nl*(1.-alpha)+alpha);
  vec3 fres=mix(f0,vec3(1.),pow5(1.-max(dot(v,h),0.)));
  return energy*fres*(.5*nl*a2/max(1.e-6,d*d*vis));
}
vec3 point(vec3 n,vec3 v,vec3 f0,float alpha,vec3 delta,vec3 hue,float range2,inout vec3 diff){
  float r2=dot(delta,delta);
  if(r2>=range2)return vec3(0.);
  vec3 energy=hue*(square(1.-square(r2/range2))*pow(max(.01,r2),-.8));
  return shadeLamp(n,v,f0,alpha,delta*inversesqrt(max(.0001,r2)),energy,diff);
}
vec3 shade(vec3 p,vec3 n,vec3 v,vec3 color,float rough,float metal) {
  vec3 f0=mix(vec3(.04),color,metal);
  float alpha=rough*rough;
  vec3 diff=mix(vec3(.073,.040,.027),vec3(.153,.132,.115),.5+.5*n.y);
  vec3 spec=shadeLamp(n,v,f0,alpha,vec3(.408248,.816497,-.408248),vec3(.1655,.1484,.122),diff);
  spec+=point(n,v,f0,alpha,vec3(0.,1.88,0.)-p,vec3(1.91,1.744,1.484),16.81,diff);
  #ifdef LOUNGE
    if(p.z< -1.55){
      for(int i=-1;i<=1;i++)
        spec+=point(n,v,f0,alpha,vec3(float(i)*2.5,1.31,-4.041)-p,vec3(.796,.342,.078),6.2001,diff);
    }else if(p.z>.15){
      spec+=point(n,v,f0,alpha,vec3(0.,1.526,4.15)-p,vec3(.914,.472,.163),16.,diff);
    }
    float side=sign(p.x);
    spec+=point(n,v,f0,alpha,vec3(side*4.12,1.7,0.)-p,
        side>0.?vec3(.152,.337,.668):vec3(.668,.213,.052),16.,diff);
  #endif
  vec3 bounce=vec3(.062,.035,.021);
  #ifdef FLOOR
    vec3 light=texture(baked,clamp(p.xz*vec2(1.,-1.)/10.4+.5,.001,.999)).rgb;
    diff=.16*(diff+bounce)+square(1.893)*light*light;
    bounce=vec3(0.);
    spec*=.74;
  #endif
  if(state.w<.5){
    vec3 env=textureLod(studio,reflect(-v,n),clamp(2.7+8.5*rough,1.,9.)).rgb;
    env=env/(1.+env*.68);
    float edge=pow5(1.-max(0.,dot(n,v)));
    spec+=env*(f0*(.8+.95*metal)+.32*edge*(1.-rough));
    spec+=metal*color*mix(vec3(.095,.047,.023),vec3(.24,.195,.146),n.y*.5+.5);
  }
  return color*(diff+bounce)*(1.-.9*metal)+spec;
}
`

export const bedLighting=`
#ifdef BED
// Average a painted stripe over the pixel footprint. Differentiate the
// signed distance: abs(distance) has a cusp right at the line centre.
float stripe(float dist,float width){
  float aa=max(.000015,.5*fwidth(dist));
  return clamp((width+aa-abs(dist))/(2.*aa),0.,min(1.,width/aa));
}
#endif
vec3 cloth(vec3 p,vec3 n,vec3 color,vec3 relief) {
  vec3 delta=vec3(0.,1.88,0.)-p;
  float d2=dot(delta,delta);
  float k=d2/16.81,falloff=1.-k*k;
  vec3 diff=mix(vec3(.073,.040,.027),vec3(.153,.132,.115),.5+.5*n.y);
  diff+=max(0.,dot(n,vec3(.408248,.816497,-.408248)))*vec3(.1655,.1484,.122);
  diff+=max(0.,dot(n,delta))*vec3(1.91,1.744,1.484)*(falloff*falloff*pow(d2,-1.3));
  #ifdef BED
    float dz=p.z-bed.w;
    bool sn=state.y>.5;
    float line=stripe(dz,sn?.0009:.00075);
    float spots=length(p.xz+vec2(0.,bed.y*.5));
    if(sn) {
      float radius=length(vec2(p.x,dz));
      line=max(line,step(0.,dz)*stripe(radius-.292,.0009));
      spots=min(spots,min(length(p.xz),min(radius,length(p.xz+vec2(0.,bed.y-.324)))));
    }
    float soft=max(.000015,.5*fwidth(spots)),size=sn?.006:.008;
    float ink=max(line*(sn?.55:.18),(1.-smoothstep(size-soft,size+soft,spots))*.66);
    color=mix(color,vec3(.86,.82,.68)*(.78+.20*relief.b),ink);
  #endif
  vec3 lit=color*(diff*1.42+vec3(.062,.035,.021))+vec3(.013,.013,.012);
  #ifdef BED
    vec2 margin=bed.xy-abs(p.xz), relative=p.xz/bed.xy;
    float edge=min(margin.x,margin.y);
    float pool=1.07-.132*dot(relative,relative)-.124*relative.x*relative.x;
    float grazing=1.-clamp(dot(n,towardsEye(p)),0.,1.);
    lit+=color*(grazing*grazing*grazing*grazing*.099);
    lit*=pool*(1.-.46*exp(-max(0.,edge)*54.));
  #endif
  return lit;
}
`
