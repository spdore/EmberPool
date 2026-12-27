#define EMBER_TEMPORAL
#include "scene.hlsli"
#include "output.hlsli"

// The same integer texel is copied in both directions. No interpolation
// of UVs or filtered sampling, including on the last partial tile.
struct PageVertex {
    float4 pos:SV_Position;
    nointerpolation int2 delta:TEXCOORD0;
};
PageVertex vs_page(Stamp area,uint id:SV_VertexID) {
    PageVertex o;
    o.pos=float4(lerp(area.a.xy,area.a.zw,corner(id)*.5+.5),0.,1.);
    o.delta=int2(area.b.xy);
    return o;
}
Restore ps_capture_page(PageVertex input){
    int3 at=int3(int2(input.pos.xy)+input.delta,0);
    Restore o;
    o.color=hdrFrame.Load(at);
    o.depth=depthFrame.Load(at);
    return o;
}
Restore ps_restore_page(PageVertex input){
    int3 at=int3(int2(input.pos.xy)+input.delta,0);
    Restore o;
    o.color=cacheRGB.Load(at);
    o.depth=cacheZ.Load(at);
    return o;
}
