#include "scene.hlsli"
#define layer int(config.x)
static const float pi=3.14159265;
float4 noiseAt(float2 p,float2 f) {
  float2 uv=p*f;
  float2 part=frac(uv);
  float2 t=part*part*(3.-2.*part);
  return (noiseField.SampleLevel(wrapLinear,(floor(uv)+t+.5)/1024.,0.)-.5)*3.38;
}
float2 walnut(float2 p) {
  float knot=noiseAt(p,float2(5.,8.)).r*21.+noiseAt(p,float2(12.,36.)).g*4.+noiseAt(p,float2(40.,56.)).b*1.7;
  float ridge=noiseAt(p,float2(22.,500.)).r+.6*noiseAt(p,float2(60.,1450.)).a;
  float pores=max(0.,noiseAt(p,float2(320.,1600.)).b-1.12);
  float vessel=max(0.,cos((p.y*2048.+knot)*pi/9.)+ridge*.23-.64);
  float scratches=scars.SampleLevel(wrapLinear,p,0.).r;
  float grain=ridge*.16-pores*.5-vessel*.76-scratches*.93+noiseAt(p,float2(960.,1780.)).g*.045;
  float rough=.39+.13*vessel+.09*pores+.12*scratches+.045*noiseAt(p,float2(19.,29.)).g+.035*ridge;
  return float2(grain,rough);
}
float oak(float2 p){
  float bends=noiseAt(p,float2(4.,10.)).g*15.+noiseAt(p,float2(9.,45.)).b*4.+noiseAt(p,float2(26.,113.)).r*1.8;
  float groove=sin((p.y*2048.+bends)*2.*pi/37.);
  float wood=147.+14.*noiseAt(p,float2(7.,24.)).a+13.*noiseAt(p,float2(8.,100.)).g
    +13.*noiseAt(p,float2(17.,440.)).r+10.*noiseAt(p,float2(60.,1200.)).a+noiseAt(p,float2(740.,2048.)).g*5.;
  return (wood-24.*exp(-16.*(groove+.3)*(groove+.3))+11.*groove)/255.;
}
float3 textiles(float2 p){
  float2 q=p*2048.;
  float4 high=noiseAt(p,2048.0.xx);
  float linen=177.+noiseAt(p,7.0.xx).r*3.+noiseAt(p,128.0.xx).b*3.+noiseAt(p,500.0.xx).r*4.+high.a*9.
    +cos((q.x+q.y)*pi*.5)*5.+sin((q.x-q.y)*pi*.5)*4.;
  float plaster=148.+noiseAt(p,6.0.xx).a*9.+noiseAt(p,24.0.xx).b*6.+noiseAt(p,200.0.xx).g*6.+noiseAt(p,900.0.xx).g*9.+high.r*8.;
  float ash=.64*noiseAt(p,float2(12.,350.)).a+.25*noiseAt(p,float2(57.,922.)).b+.32*noiseAt(p,float2(6.,36.)).r;
  float sweep=cos((q.y+11.*noiseAt(p,float2(3.,9.)).b)*pi/53.)+.4*noiseAt(p,float2(12.,48.)).g;
  ash=195.+12.*ash-22.*max(0.,sweep-.73)-24.*max(0.,noiseAt(p,float2(320.,1600.)).b-1.28)+6.*noiseAt(p,float2(305.,756.)).r;
  return float3(linen,plaster,ash)/255.;
}
float2 heightPair(float2 p){
  float2 pair=0.;
  if(layer==1)pair=walnut(p);
  else{
    float2 q=p*1024.;
    float nap=noiseAt(p,float2(820.,1024.)).a;
    if(layer==3){
      float strands=cos((q.x+q.y)*pi*.5)*sin((q.x-q.y)*pi*.25);
      float wool=.18*strands+.16*nap+.18*noiseAt(p,float2(260.,440.)).r+.065*noiseAt(p,float2(48.,68.)).g;
      pair=float2(wool,.72+.064*nap+.06*strands);
    }else if(layer==4){
      float2 cell=p*76.;
      float2 ip=floor(cell), f=frac(cell);
      float h1=3.,h2=3.;
      for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
        float2 offset=float2(i,j);
        float2 d=offset+noiseField.SampleLevel(wrapLinear,(ip+offset+.5)/1024.,0.).rg-f;
        float dist=dot(d,d);
        h2=min(h2,max(h1,dist));
        h1=min(h1,dist);
      }
      float ridge=1.-smoothstep(.0,.12,sqrt(h2)-sqrt(h1));
      pair=float2(-.63*ridge+.07*nap,.47+.05*nap+.18*sqrt(h1));
    }else{
      float wear=.14*noiseAt(p,float2(34.,41.)).r+.06*noiseAt(p,float2(440.,570.)).a+.02*noiseAt(p,float2(940.,850.)).b;
      float scratch=scars.SampleLevel(wrapLinear,p,0.).g;
      pair=float2(wear*.24-scratch*.39,.27+wear*.145+.42*scratch);
    }
  }
  return pair;
}
struct GrainPlanes {float linen:SV_Target0;float plaster:SV_Target1;float ash:SV_Target2;};
GrainPlanes ps_grains(Full input){
  float3 g=textiles(input.st);
  GrainPlanes planes={g.x,g.y,g.z};
  return planes;
}
float4 ps_surface(Full input):SV_Target {
  float2 st=input.st;
  float magnitude=layer==1?.39:layer==3?.82:layer==4?.47:.8;
  float2 dx=float2(layer==1?1./2048.:1./1024.,0.);
  float sx=heightPair(st-dx).x-heightPair(st+dx).x;
  float sy=heightPair(st+dx.yx).x-heightPair(st-dx.yx).x;
  return float4(.5+.498*magnitude*float2(sx,sy),heightPair(st).y,layer==1?oak(st):1.);
}
