#include "scene.hlsli"
Full vs_full(uint id:SV_VertexID) {
    Full o;
    o.st=float2((id<<1)&2,id&2);
    o.pos=float4(o.st*float2(2,-2)+float2(-1,1),0,1);
    return o;
}
// A distinct single-mip SRV makes each source subresource read-only.
float4 ps_mip(Full input):SV_Target {
    return pyramid.SampleLevel(clampLinear,float3(input.st,0.),0.);
}
#include "output.hlsli"
// Use identical coordinates for the fullscreen triangle and every retained
// rectangle. Interpolated UVs depend on the primitive and driver. On a
// fused MAD, a negative residual means the multiply rounded up. Step back
// one ULP to match the truncation of the reference fullscreen interpolator.
float2 displayUV(float2 pixel) {
    precise float2 uv=pixel*canvas.xy;
    precise float2 residual=mad(pixel,canvas.xy,-uv);
    return asfloat(asuint(uv)-uint2(residual<0.));
}
float4 resolveHDR(Full input) {
    float2 st=displayUV(input.pos.xy),dx=float2(canvas.x,0.),dy=float2(0.,canvas.y);
    float3 c=source.SampleLevel(clampLinear,st,0.).rgb;
    float3 surround=.25*(source.SampleLevel(clampLinear,st-dx,0.).rgb+source.SampleLevel(clampLinear,st+dx,0.).rgb+
        source.SampleLevel(clampLinear,st-dy,0.).rgb+source.SampleLevel(clampLinear,st+dy,0.).rgb);
    return finishPixel(input,c,surround);
}
float4 ps_resolve(Full input):SV_Target {
    return resolveHDR(input);
}
float4 ps_resolve_tile(float4 pos:SV_Position):SV_Target {
    Full input;
    input.pos=pos;
    input.st=0.;
    return resolveHDR(input);
}
float4 vs_tile(Stamp a,uint id:SV_VertexID):SV_Position {
    return float4(lerp(a.a.xy,a.a.zw,corner(id)*.5+.5),0.,1.);
}
Restore ps_restore(float4 pos:SV_Position) {
    int3 at=int3(int2(pos.xy),0);
    Restore outp;
    outp.color=cacheRGB.Load(at);
    outp.depth=cacheZ.Load(at);
    return outp;
}
float4 ps_restore_color(float4 pos:SV_Position):SV_Target {
    return cacheRGB.Load(int3(int2(pos.xy),0));
}
