#include "scene.hlsli"
#include "light.hlsli"
struct Sphere {
    float4 pos:SV_Position;
    nointerpolation uint idx:TEXCOORD0;
    nointerpolation float3 centre:TEXCOORD1;
    float2 slope:TEXCOORD2;
};
struct Hit {float4 color:SV_Target;float depth:SV_Depth;};
Sphere vs_ball(uint id:SV_VertexID,uint index:SV_InstanceID){
    Sphere o;
    o.idx=index;
    float4 ball=balls[index];
    float3 centre=o.centre=viewSpace(ball.xyz);
    float r=ball.w,d=centre.z;
    float2 v=corner(id);
    if(eye.w>.5)o.slope=centre.xy+r*v;
    else {
        float a=max(d*d-r*r,.000001);
        o.slope=(centre.xy*d+v*r*sqrt(centre.xy*centre.xy+a))/a;
    }
    o.pos=float4(o.slope*lens.xy+float2(rightAxis.w,upAxis.w),0.,1.); // lens jitter
    if(r<.00001||d<=r||((uint)state.z&(1u<<index)))o.pos=float4(2.,2.,2.,1.);
    return o;
}
Hit ballLighting(Sphere input) {
    uint idx=input.idx;
    float3 centre=input.centre;
    float4 ball=balls[idx];
    float3 sight=normalize(float3(input.slope*(1.-eye.w),1.));
    float3 delta=float3(input.slope*lerp(centre.z,1.,eye.w)-centre.xy,0.);
    float3 closest=delta-sight*dot(delta,sight);
    float h2=ball.w*ball.w-dot(closest,closest);
    clip(h2);
    float3 offset=closest-sight*sqrt(max(0.,h2));
    float depth=centre.z+offset.z;
    Hit hit;
    hit.depth=.5+.5*(depth*lens.z+lens.w)/lerp(depth,1.,eye.w);
    float3 normal=viewToWorld(offset/ball.w);
    float3 pos=ball.xyz+normal*ball.w;
    float4 rotation=spins[idx];
    float3 q=-rotation.xyz;
    float3 p=normal+2.*cross(q,cross(q,normal)+rotation.w*normal);
    float lat=asin(clamp(p.y,-1.,1.));
    float2 uv=float2(atan2(p.x,p.z),lat)*.318309886+.5;
    float3 wear=resin.Sample(aniso,uv).rgb;
    float3 color=dyes[idx].rgb;
    uint meta=asuint(dyes[idx].w);
    float number=float((meta>>22)&15u);
    if(number>.5){
        float w=max(.00001,.5*fwidth(p.y));
        if(number>8.5)color=lerp(color,float3(1.,.913,.731),smoothstep(.60876-w,.60876+w,abs(p.y)));
        float2 badge=float2(atan2(p.x*sign(p.z),abs(p.z)),lat);
        float dist=length(badge),aa=max(.0001,.5*fwidth(dist));
        float2 cell=float2(fmod(number-1.,4.),floor((number-1.)*.25));
        float2 typeUV=float2(badge.x,-badge.y)*.867+.5;
        float ink=digits.SampleBias(aniso,(cell+clamp(typeUV,.01,.99))*.25,-.26).r;
        float3 ivory=lerp(.0036,float3(1.,.939,.799),ink);
        color=lerp(color,ivory,1.-smoothstep(.47-aa,.47+aa,dist));
    }
    color*=.989+.034*wear.b;
    float rough=clamp(.065+wear.b*.175,.068,.31);
    float3 n=normalize(normal+viewToWorld(float3((wear.rg-.5)*.044,0.)));
    float3 v=-viewToWorld(sight);
    float3 lit=shade(pos,n,v,color,rough,.018,false,false);
    lit+=color*(float3(.16,.18,.155)+max(0.,-n.y)*float3(.044,.117,.104));
    float3 reflection=reflect(-v,n);
    float3 sheen=studio.SampleLevel(clampLinear,reflection*float3(1,-1,1),clamp(rough*9.-.42,.0,2.6)).rgb;
    sheen=lerp(sheen,theme.rgb*.68,1.-smoothstep(-.15,.01,reflection.y));
    float ao=0.;
    float3 bleed=0.;
    // Walk candidates in the original summation order. Only the broad
    // phase runs on the CPU; the fragment still applies the exact test.
    [loop]for(uint bits=meta&0x3fffffu;bits;bits&=bits-1u){
        uint i=firstbitlow(bits);
        float3 other=(balls[i].xyz-pos)/bed.z;
        float dist=dot(other,other);
        if(dist>30.||balls[i].w<.001)continue;
        float cosine=max(0.,dot(other,n));
        ao+=cosine*exp(-dist*1.08);
        bleed+=cosine*dyes[i].rgb*exp(-dist*.44)*.047;
    }
    lit=(lit+bleed+theme.rgb*max(0.,-n.y)*.165)*max(.43,1.-ao*1.49);
    float fresnel=.069+.73*fifth(1.-saturate(dot(v,n)));
    hit.color=float4(lerp(lit,sheen,fresnel)*(.56+.44*smoothstep(.0,.41,pos.y/bed.z)),0.);
    return hit;
}
Hit ps_ball(Sphere input) {return ballLighting(input);}
struct PerSampleSphere {
    float4 pos:SV_Position;
    nointerpolation uint idx:TEXCOORD0;
    nointerpolation float3 centre:TEXCOORD1;
    sample float2 slope:TEXCOORD2;
};
Hit ps_ms_ball(PerSampleSphere s) {
    Sphere input;
    input.pos=s.pos;input.idx=s.idx;input.centre=s.centre;input.slope=s.slope;
    return ballLighting(input);
}
struct Shadow {
    float4 pos:SV_Position;
    float2 local:TEXCOORD0;
    nointerpolation float2 offset:TEXCOORD1;
};
Shadow vs_contact(uint id:SV_VertexID,uint i:SV_InstanceID) {
    Shadow o;
    float4 b=balls[i];
    o.local=3.3*corner(id);
    o.offset=b.xz/(1.46-bed.z);
    float2 p=b.xz+o.local*bed.z;
    bool kept=((uint)state.z&(1u<<i))!=0;
    o.pos=kept||b.w<bed.z*.99999?float4(2.,2.,2.,1.):project(float3(p.x,.00015,p.y));
    return o;
}
float4 ps_contact(Shadow s):SV_Target{
    float2 p=s.local-s.offset,d=float2(0.,.55);
    float shade=exp(-dot(p,p)*1.12)+exp(-dot(p+d,p+d)*1.12)+exp(-dot(p-d,p-d)*1.12);
    float h=dot(s.local,s.local);
    float ao=(1.-.85*exp(-h*2.45))*(1.-.28*exp(-h*.46))*(1.-.245*shade);
    return float4(.001,.0006,.0003,(1.-ao)*(1.-smoothstep(7.,10.8,h)));
}
