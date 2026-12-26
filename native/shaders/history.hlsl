#define EMBER_TEMPORAL
#include "scene.hlsli"
#include "output.hlsli"
// Reproject at the display pixel centre. The depth is the actual current
// surface depth, including the analytic sphere intersection. No velocities
// or frame generation. History stores unclipped linear light and eye depth.
struct TemporalOutput {float4 show:SV_Target0; float4 history:SV_Target1;};
TemporalOutput ps_temporal(Full s){
    int2 p=int2(s.pos.xy);
    float4 raw=hdrFrame.Load(int3(p,0));
    float z=depthFrame.Load(int3(p,0))*2.-1.;
    float d=eye.w>.5?(z-lens.w)/lens.z:lens.w/(z-lens.z);
    float2 ndc=s.st*float2(2.,-2.)+float2(-1.,1.-config.x);
    float2 slope=ndc/lens.xy;
    float3 world=eye.xyz+viewToWorld(float3(slope*lerp(d,1.,eye.w),d));
    float4 oldClip=mul(model,float4(world,1.));
    float2 old=oldClip.xy/max(oldClip.w,.0001);
    float4 hist=previousFrame.SampleLevel(clampLinear,old,0.);
    float3 c=raw.rgb;
    float3 a=hdrFrame.Load(int3(p+int2(1,0),0)).rgb;
    float3 b=hdrFrame.Load(int3(p-int2(1,0),0)).rgb;
    float3 e=hdrFrame.Load(int3(p+int2(0,1),0)).rgb;
    float3 f=hdrFrame.Load(int3(p-int2(0,1),0)).rgb;
    float3 around=.25*(a+b+e+f);
    float3 lo=min(c,min(min(a,b),min(e,f))),hi=max(c,max(max(a,b),max(e,f)));
    float3 limit=.06*(hi-lo)+.003*c;
    float3 clamped=clamp(hist.rgb,lo-limit,hi+limit);
    float valid=all(abs(old-.5)<.5) && oldClip.w>0. && config.y>0.;
    float diff=abs(hist.a-oldClip.z);
    float slopeDepth=max(abs(ddx(d)),abs(ddy(d)));
    float reject=saturate((diff-.0027*d-1.25*slopeDepth)/(.018*d+.00001));
    float edge=saturate(abs(dot(c-around,float3(.25,.52,.23)))*1.4);
    float weight=valid*config.y*(1.-.92*reject);
    if(config.z>0. && raw.a<.95)weight=min(.16,weight);
    float3 integrated=lerp(c,clamped,weight);
    TemporalOutput o;
    o.history=float4(integrated,d);
    // Reconstruction sharpening is display-only and never fed back.
    float3 sharp=clamp(integrated-around,-.18*integrated,.18*integrated);
    float3 outRGB=integrated+sharp*(.28-.29*edge);
    float noise=frac(52.982*frac(dot(s.pos.xy,float2(.06711,.005837))));
    o.show=float4(film(max(outRGB,0.))+(noise-.5)/255.,1.);
    return o;
}
