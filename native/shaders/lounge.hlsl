#include "scene.hlsli"
struct Flask {
    float4 pos:SV_Position;
    float3 tint:COLOR0;
    float3 cap:COLOR1;
    float3 N:TEXCOORD0;
    float3 V:TEXCOORD1;
    float4 wrap:TEXCOORD2;
    float warm:TEXCOORD3;
};
Flask vs_bottle(Vertex v,Instance obj){
    Flask o;
    float4 finish=obj.finish,size=obj.size,base=obj.base;
    uint glass=obj.finish.x&3;
    o.tint=glass==0?float3(.45,.074,.008):glass==1?float3(.016,.124,.063):glass==2?float3(.084,.006,.009):float3(.68,.224,.016);
    o.cap=finish.x<3.5?float3(.46,.21,.048):finish.x<7.5?float3(.32,.017,.005):float3(.026,.012,.008);
    float h=v.uv.y;
    if(h>.5 && h<.8)h+=size.z-.62;
    o.wrap=float4(v.uv.x,h,fmod(finish.w,4.),floor(finish.w*.25));
    float2x2 rot=float2x2(base.w,-size.w,size.w,base.w);
    float2 radial=mul(rot,v.p.xz);
    float radius=v.uv.y<.69?size.x:.04;
    float3 p=base.xyz+float3(radial.x*radius,h*size.y,radial.y*radius);
    float2 nx=mul(rot,v.n.xz);
    o.N=normalize(float3(nx.x,v.n.y*radius/size.y,nx.y));
    o.V=eye.xyz-p;
    float3 dist=p-float3(clamp(floor(p.x/2.5+.5),-1.,1.)*2.5,1.31,-4.041);
    o.warm=1./(.38+dot(dist,dist));
    o.pos=project(p);
    return o;
}
float stripe(float d,float k){return exp2(-k*d*d);}
float4 ps_bottle(Flask o):SV_Target{
    float3 n=normalize(o.N),v=normalize(o.V);
    float head=max(0.,n.z),facing=saturate(dot(n,v)),h=o.wrap.y;
    float2 paper=float2(.5+(.5-o.wrap.x)*2.49333,(.463-h)/.295);
    float2 width=max(fwidth(paper),.0001);
    float2 border=saturate(.5+(.5-abs(paper-.5))/width);
    float2 uv=(o.wrap.zw+.016+saturate(paper)*.968)*.25;
    float2 dx=ddx(paper)*.242,dy=ddy(paper)*.242;
    float foot=stripe(h-.061,620.);
    float3 lamp=float3(1.,.57,.225);
    float shade=(.24+.62*head+.14*facing);
    float3 fill=float3(.16,.142,.128)+o.warm*lamp*(.33+.29*max(n.y,0.));
    float3 color=o.tint*(fill+float3(.128,.062,.024)+lamp*foot*.73)*shade;
    float d=n.x-.34*v.x;
    float shine=.44*stripe(d+.49,1250.)+.3*stripe(d-.73,570.);
    shine+=.12*stripe(d-.42,95.)*max(0.,n.y);
    float fresnel=1.-facing;
    color+=float3(1.,.84,.60)*(shine*head+.075*fresnel*fresnel);
    float hw=max(fwidth(h),.001);
    float rings=saturate(.5+(.004-min(abs(h-.87),abs(h-.961)))/hw);
    float3 seal=o.cap*(fill+.21)*shade+float3(1.,.8,.43)*shine;
    color=lerp(color,seal,smoothstep(.886-hw*.5,.886+hw*.5,h));
    color=lerp(color,float3(.85,.45,.12)*(.6+shine),rings);
    if(border.x*border.y>0.) {
        float3 ink=labels.SampleGrad(aniso,uv,dx,dy).rgb;
        color=lerp(color,ink*(fill+float3(.104,.078,.056))*shade,border.x*border.y);
    }
    return float4(color,1.);
}
struct Glow {
    float4 pos:SV_Position;
    float2 zone:TEXCOORD0;
    nointerpolation float4 ink:COLOR0;
    nointerpolation float disc:TEXCOORD1;
};
Glow vs_stamp(Stamp s,uint id:SV_VertexID){
    Glow o;
    o.zone=corner(id);o.ink=s.b;o.disc=0.;
    float2 p=s.a.xz+.5*o.zone*float2(s.a.w,s.b.x);
    o.pos=project(float3(p.x,s.a.y,p.y));
    return o;
}
Glow vs_glow(Stamp s,uint id:SV_VertexID){
    Glow o;
    o.zone=corner(id);o.ink=s.b;o.disc=0.;
    float3 p=viewSpace(s.a.xyz);
    p.xy+=.5*o.zone*s.a.w;
    o.pos=clipSpace(p);
    return o;
}
float4 glowColor(Glow o) {
    float r=length(o.zone),q=max(0.,1.-r);
    return float4(o.ink.rgb,o.ink.w*sq(q)*(.105+.895/(1.+r*10.)));
}
float4 stampColor(Glow o) {
    float r=dot(o.zone,o.zone);
    float a=(1.-smoothstep(.035,.61,r))*.75+.2*(1.-smoothstep(.0,1.,r));
    return float4(.005,.002,0.,a*o.ink.y);
}
// On a normal frame the transparent corners contribute exactly zero RGB.
// The optional temporal diagnostic also needs the original alpha channel.
float4 ps_glow(Glow o):SV_Target {return glowColor(o);}
float4 ps_stamp(Glow o):SV_Target {return stampColor(o);}
[earlydepthstencil] float4 ps_glow_disc(Glow o):SV_Target {
    clip(1.-dot(o.zone,o.zone));
    return glowColor(o);
}
[earlydepthstencil] float4 ps_stamp_disc(Glow o):SV_Target {
    clip(1.-dot(o.zone,o.zone));
    return stampColor(o);
}
Glow vs_path(Stamp s,uint id:SV_VertexID) {
    Glow o;
    o.zone=corner(id);
    float2 delta=s.a.zw-s.a.xy,p;
    o.disc=s.b.y;
    if(o.disc<0.)p=s.a.xy+abs(o.disc)*float2(o.zone.x,o.zone.y*.5+.5);
    else{
        float2 n=normalize(float2(-delta.y,delta.x));
        p=lerp(s.a.xy,s.a.zw,.5+.5*o.zone.x)+n*(.5*o.disc*o.zone.y);
    }
    float3 color=s.b.w<.5?float3(1.,.925,.71):s.b.w<1.5?float3(1.,.635,.169):
        s.b.w<2.5?float3(.14,.86,.74):float3(1.,.16,.095);
    o.ink=float4(color,s.b.z);
    o.pos=project(float3(p.x,s.b.x,p.y));
    return o;
}
float4 ps_path(Glow o):SV_Target{
    float2 p=float2(o.zone.x,o.zone.y*.5+.5);
    if(o.disc<0. && dot(p,p)>1.)discard;
    return o.ink;
}
