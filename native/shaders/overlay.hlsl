#include "scene.hlsli"

// One 32-byte instance for a glyph, illustration, rounded panel or stroke.
// Source coordinates are exact 12-bit integers. Output stays in display RGB.
struct Overlay {
    float4 pos:SV_Position;
    noperspective float2 uv:TEXCOORD0;
    nointerpolation float4 paint:COLOR0;
    nointerpolation float4 shape:TEXCOORD1;
};
float2 unpack2(float v){
    uint n=(uint)v;
    return float2(n&4095,n>>12);
}
Overlay vs_overlay(Stamp s,uint id:SV_VertexID){
    Overlay o;
    float2 a=corner(id),t=.5*a+.5;
    uint c=(uint)s.b.x;
    o.paint=float4(float3(c>>16,(c>>8)&255,c&255)/255.,s.b.y);
    float2 q=s.a.xy+t*s.a.zw;
    o.shape=float4(.5*s.a.zw,s.b.zw);
    if(s.b.w>0.){
        o.uv=(unpack2(s.b.z)+t*unpack2(s.b.w))*float2(1./4096.,1./2048.);
    }else if(s.b.z<0.){
        // The stroke parameters are two endpoints and the line width.
        float2 v=s.a.zw-s.a.xy;
        float d=max(.001,length(v));
        float2 axis=v/d,n=float2(-axis.y,axis.x);
        float radius=-.5*s.b.z;
        q=lerp(s.a.xy,s.a.zw,t.x)+axis*a.x*(radius+1.)+n*a.y*(radius+1.);
        o.uv=a*float2(.5*d+radius+1.,radius+1.);
        o.shape=float4(.5*d+radius,radius,radius,0.);
    }else{
        // Keep a one-pixel exterior border for analytic antialiasing.
        q+=a;
        o.uv=a*(o.shape.xy+1.);
    }
    o.pos=float4(q*canvas.xy*float2(2.,-2.)+float2(-1.,1.),0.,1.);
    return o;
}
float4 ps_overlay(Overlay o):SV_Target{
    if(o.shape.w>0.)return hud.SampleBias(clampLinear,o.uv,-.4)*o.paint;
    float2 r=abs(o.uv)-o.shape.xy+o.shape.z;
    float d=length(max(r,0.))+min(max(r.x,r.y),0.)-o.shape.z;
    float opacity=saturate(.5-d);
    if(o.shape.w<0.)opacity-=saturate(.5-d+o.shape.w);
    return float4(o.paint.rgb,o.paint.a*opacity);
}
