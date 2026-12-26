#define EMBER_MULTI
#include "scene.hlsli"
#include "output.hlsli"
float3 mean4(int2 at){
    return .25*(source.Load(at,0).rgb+source.Load(at,1).rgb+source.Load(at,2).rgb+source.Load(at,3).rgb);
}
float4 ps_ms_resolve(Full input):SV_Target {
    int2 p=int2(input.pos.xy),end=int2(round(1./canvas.xy))-1;
    float3 c=mean4(p);
    float3 surround=.25*(mean4(max(p-int2(1,0),0))+mean4(min(p+int2(1,0),end))+
        mean4(max(p-int2(0,1),0))+mean4(min(p+int2(0,1),end)));
    return finishPixel(input,c,surround);
}
float4 ps_quad(Full input):SV_Target {
    int2 p=int2(input.pos.xy);
    float3 c=mean4(p);
    float2 sign2=1.-2.*float2(p&1);
    float3 near=c+.5*(sign2.x*ddx_fine(c)+sign2.y*ddy_fine(c));
    return finishPixel(input,c,near);
}
float4 ps_cross(Full input):SV_Target {
    int2 p=int2(input.pos.xy),end=int2(round(1./canvas.xy))-1;
    float3 c=mean4(p);
    float3 near=.25*(source.Load(max(p-int2(1,0),0),1).rgb+source.Load(min(p+int2(1,0),end),2).rgb+
        source.Load(max(p-int2(0,1),0),3).rgb+source.Load(min(p+int2(0,1),end),0).rgb);
    return finishPixel(input,c,near);
}
Restore ps_ms_restore(float4 pos:SV_Position,uint lane:SV_SampleIndex) {
    Restore o;
    o.color=cacheRGB.Load(int2(pos.xy),lane);
    o.depth=cacheZ.Load(int2(pos.xy),lane);
    return o;
}
