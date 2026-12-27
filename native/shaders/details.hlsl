#include "scene.hlsli"
struct FX {float4 pos:SV_Position;float2 p:TEXCOORD0;};
FX vs_pulse(uint id:SV_VertexID) {
    FX o;
    o.p=corner(id);
    float r=pulse.w<0.?bed.z*1.85:pulse.z==1.?.38:pulse.z==3.?.26:.185;
    float2 p=pulse.xy+r*o.p;
    o.pos=project(float3(p.x,.0011,p.y));
    return o;
}
float4 ps_pulse(FX s):SV_Target {
    float r=length(s.p),t=pulse.w;
    float3 color=pulse.z==1.?float3(1.,.39,.052):pulse.z==2.?float3(.22,.57,1.):pulse.z==3.?float3(.115,.98,.71):float3(1.,.215,.19);
    float a=atan2(s.p.y,s.p.x);
    float cut=.71+.29*cos(8.*a+6.*t);
    float radius=t<0.?.76:pulse.z==3.?1.-t:.18+.73*(1.-sq(1.-t));
    float d=abs(r-radius);
    float energy=exp(-78.*d)+.21*exp(-19.*d);
    float glow=t<0.?.68:sq(1.-t);
    float dust=t<0.?0.:.31*max(0.,cos(16.*a-t*3.))*exp(-13.*d);
    return float4(color,(energy*cut+dust)*glow*(1.-smoothstep(.89,1.,r)));
}
float2 turn2(float2 v,float a){float x,y;sincos(a,y,x);return float2(x*v.x-y*v.y,y*v.x+x*v.y);}
float4 overlay(float3 p){
    p.xy=turn2(p.xy,-.49-.055*sin(config.z*4.))+float2(-2.5,-1.85)*(1.-config.w);
    return float4(float2(-.6,-.18)+p.xy*config.xy,.5-.125*p.z,1.);
}
struct Powder {
    float4 pos:SV_Position;float3 N:TEXCOORD0;float2 st:TEXCOORD1;
    nointerpolation float3 color:COLOR0;nointerpolation uint kind:TEXCOORD2;
};
Powder vs_chalk(Vertex v) {
    Powder o;
    float3 p=v.p,n=v.n.xyz;
    float t=config.z,f=t*21.991149;
    o.color=pow(abs(v.color.rgb),2.2);
    o.kind=v.surface.x;
    o.st=v.uv;
    if(impact.x>0.){
        float a=-.25+.17*cos(f),b=.47*sin(f*.53),c=.13*cos(f);
        p.yz=turn2(p.yz,a);n.yz=turn2(n.yz,a);
        p.xz=turn2(p.xz,b);n.xz=turn2(n.xz,b);
        p.xy=turn2(p.xy,c);n.xy=turn2(n.xy,c);
        p+=float3(.109*sin(f),-.048+.044*sq(sin(f))+.68*(1.-config.w),.027*cos(f));
    }else{
        p.xz=turn2(p.xz,t*5.7);n.xz=turn2(n.xz,t*5.7);
    }
    o.N=n;o.pos=overlay(p);
    return o;
}
float4 ps_chalk(Powder o):SV_Target{
    float3 c=o.color,n=normalize(o.N);
    float2 st=o.st;
    if(o.kind==6)c*=fibre.Sample(aniso,float3(st.yx*float2(2.8,.23),2.))/.76;
    if(o.kind==15){
        if(st.y>.16 && st.y<.79)c=artwork.Sample(aniso,(float2(2192.,1370.)+float2(st.x,(.79-st.y)/.63)*float2(768.,192.))/float2(3200.,1600.)).rgb;
        if(min(abs(st.y-.1),abs(st.y-.87))<.017)c=float3(.62,.37,.105);
    }
    if(o.kind==14)c=lerp(o.color,float3(.035,.26,.47),smoothstep(.18,.78,config.z));
    if(o.kind==16)c*=weave.Sample(aniso,st*.55).b*1.4;
    float key=max(0.,dot(n,normalize(float3(1.,4.,5.))));
    float rim=max(0.,dot(n,normalize(float3(-2.,1.,-2.))));
    return float4(c*(float3(.39,.36,.34)+key*float3(.78,.71,.62)+rim*float3(.2,.45,.62)),1.);
}
FX vs_dust(uint id:SV_VertexID,uint index:SV_InstanceID){
    float i=index,p=config.z-.185-fmod(i,32.)*.022,f=saturate(p*2.56);
    float3 pos=float3(sin(i*51.)*(.12+f*.55)-f*.24,.05-f*f*.85+f*sin(i*8.)*.2,.16+.28*sin(i)*f);
    FX o;
    o.p=corner(id);pos.xy+=o.p*.007*(1.-f);
    o.pos=p>0. && p<.39?overlay(pos):float4(2.,2.,2.,1.);
    return o;
}
float4 ps_dust(FX o):SV_Target{return float4(.39,.66,1.,saturate(1.-dot(o.p,o.p)));}
