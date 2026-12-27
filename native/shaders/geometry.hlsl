#include "scene.hlsli"
#include "light.hlsli"

struct Surface {
    float4 pos:SV_Position;
    float3 wp:TEXCOORD0;
    float3 n:TEXCOORD1;
    float3 local:TEXCOORD2;
    float2 st:TEXCOORD3;
    nointerpolation float4 pigment:COLOR0;
    nointerpolation uint4 params:TEXCOORD4;
};
float3 place(float3 p,inout float3 n,Instance o){
    if(o.base.w==1.)p=sign(p)*(o.size.xyz-o.size.w)+o.size.w*n;
    else if(o.base.w==2.){
        p.xz*=lerp(o.size.x,o.size.z,p.y);
        p.y*=o.size.y;
        if(abs(n.y)<.5)n=normalize(float3(n.x,(o.size.x-o.size.z)/o.size.y,n.z));
    }else if(o.base.w==3.)p=o.size.x*(p-.25*n)+o.size.y*n;
    return o.base.xyz+p;
}
Surface localSurface(Vertex v){
    Surface s;
    s.local=s.wp=v.p;
    s.pos=project(v.p);
    s.st=v.uv;
    s.n=v.n.xyz;
    s.params=v.surface;
    s.pigment=float4(linearColor(v.color.rgb),v.color.a);
    return s;
}
struct ModelVertex {
    float3 p:POSITION;
    float4 n:NORMAL;
};
struct Finish { float4 color;uint4 params; };
cbuffer Paint : register(b2) { Finish finishes[64]; };
Surface solidSurface(ModelVertex v){
    uint index=(uint)round(v.n.w*32767.);
    Vertex full;
    full.p=v.p;full.n=v.n;full.uv=0.;
    full.color=finishes[index].color;full.surface=finishes[index].params;
    return localSurface(full);
}
Surface vs_inst(ModelVertex v,Instance o){
    Surface s;
    s.local=v.p;s.n=v.n.xyz;s.st=0.;
    s.wp=place(v.p,s.n,o);
    s.pos=project(s.wp);
    s.params=o.finish;
    s.pigment=float4(linearColor(o.ink.rgb),o.ink.a);
    return s;
}
float4 vs_depth(ModelVertex v,Instance o):SV_Position {float3 n=v.n.xyz;return project(place(v.p,n,o));}
Surface vs_fixed(Vertex v){return localSurface(v);}
Surface vs_quarter(ModelVertex v,uint i:SV_InstanceID){
    Surface s=solidSurface(v);
    float2 sign2=float2(1.-float((i&1)*2),1.-float(i&2));
    s.wp.xz*=sign2;
    s.n.xz*=sign2;
    s.pos=project(s.wp);
    return s;
}
Surface vs_cue(ModelVertex v){
    Surface s=solidSurface(v);
    s.wp=mul(model,float4(v.p,1)).xyz;
    s.n=mul((float3x3)model,v.n.xyz);
    s.pos=project(s.wp);
    return s;
}
float2 coord(Surface s) {
    float3 p=s.wp;
    return (s.params.w>0?float2(p.z+p.y*.36,p.x+p.y):float2(p.x+p.y*.47,p.z+p.y))*float(s.params.z)/48.;
}
float3 reliefNormal(float3 n,float3 p,float2 uv,float2 detail,float gain) {
    float3 px=ddx(p),py=ddy(p);
    float2 sx=ddx(uv),sy=ddy(uv);
    float3 ax=cross(py,n),ay=cross(n,px);
    float3 tx=ax*sx.x+ay*sy.x,ty=ax*sx.y+ay*sy.y;
    float inv=rsqrt(max(max(dot(tx,tx),dot(ty,ty)),1.e-20));
    return normalize(n+gain*inv*((detail.r-.5)*tx+(detail.g-.5)*ty));
}
float4 cloth(Surface s,bool surface) {
    float3 p=s.wp;
    float2 uv=coord(s);
    float grain=fibre.SampleBias(aniso,float3(uv,0.),-.32);
    float3 detail=weave.SampleBias(aniso,uv*2.53,-.24).rgb;
    float3 nap=weave.SampleBias(aniso,uv*.34,-.22).rgb;
    float3 color=s.pigment.rgb*(grain/.68*(.887+.16*detail.b)*(1.+.19*(nap.b-.72)+.065*(nap.r-.5)));
    float3 n=surface?normalize(float3((detail.r-.5)*1.28,1.,(detail.g-.5)*1.28)):
        reliefNormal(normalize(s.n),p,uv,detail.rg,1.28);
    float3 delta=float3(0.,1.88,0.)-p;
    float d2=dot(delta,delta);
    float k=d2/16.81,falloff=1.-k*k;
    float3 diffuse=lerp(float3(.073,.040,.027),float3(.153,.132,.115),.5+.5*n.y);
    diffuse+=max(0.,dot(n,float3(.408248,.816497,-.408248)))*float3(.1655,.1484,.122);
    diffuse+=max(0.,dot(n,delta))*float3(1.91,1.744,1.484)*(falloff*falloff*pow(d2,-1.3));
    if(surface){
        float dz=p.z-bed.w;
        float stroke=abs(dz);
        float spots=length(p.xz+float2(0.,bed.y*.5));
        bool sn=state.y>.5;
        if(sn) {
            stroke=min(stroke,max(-dz,abs(length(float2(p.x,dz))-.292)));
            spots=min(spots,min(length(p.xz),min(length(float2(p.x,dz)),length(p.xz+float2(0.,bed.y-.324)))));
        }
        float aa=max(.000015,.5*fwidth(stroke)),halfWidth=sn?.0009:.00075;
        float mark=(1.-smoothstep(max(0.,halfWidth-aa),halfWidth+aa,stroke))*min(1.,halfWidth/aa);
        float soft=max(.000015,.5*fwidth(spots)),size=sn?.006:.008;
        float ink=max(mark*(sn?.55:.18),(1.-smoothstep(size-soft,size+soft,spots))*.66);
        color=lerp(color,float3(.86,.82,.68)*(.78+.20*detail.b),ink);
    }
    float3 lit=color*(diffuse*1.42+float3(.062,.035,.021))+float3(.013,.013,.012);
    if(surface){
        float2 margin=bed.xy-abs(p.xz),relative=p.xz/bed.xy;
        float edge=min(margin.x,margin.y);
        float pool=1.07-.132*dot(relative,relative)-.124*relative.x*relative.x;
        float grazing=1.-saturate(dot(n,towardsEye(p)));
        lit+=color*(sq(sq(grazing))*.099);
        lit*=pool*(1.-.46*exp(-max(0.,edge)*54.));
    }
    return float4(lit,1.);
}
float4 ps_bed(Surface s):SV_Target{return cloth(s,true);}
float4 ps_rails(Surface s):SV_Target{return cloth(s,false);}
float4 ps_shaft(Surface s):SV_Target{
    float2 axis=butt.xz-tip.xz;
    float along=saturate(dot(s.wp.xz-tip.xz,axis)/max(1.e-5,dot(axis,axis)));
    float3 centre=lerp(tip.xyz,butt.xyz,along);
    float2 d=(s.wp.xz-centre.xz)/(.008+centre.y*.26);
    return float4(0.,0.,0.,.42*exp(-centre.y*8.-dot(d,d)));
}

float4 finishSurface(Surface s,bool lounge,bool woodFloor,bool glass,bool cue,uint kind) {
    float opacity=1.;
    float3 wp=s.wp;
    if(cue){
        float3 pt=viewSpace(wp);
        opacity=butt.w*smoothstep(.19,.49,pt.z);
        clip(opacity-.002);
        // Only candidate silhouettes can attenuate the shaft. Keep the
        // same multiplication order, including ties in the depth test.
        [loop]for(uint m=(uint)impact.y;m;m&=m-1u){
            int j=firstbitlow(m);
            float3 q=viewSpace(balls[j].xyz);
            if(q.z<=pt.z)continue;
            float k=eye.w>.5?1.:q.z/pt.z;
            opacity*=smoothstep(1.04,1.48,length(pt.xy*k-q.xy)/bed.z);
        }
        clip(opacity-.002);
    }
    float3 color=s.pigment.rgb;
    float rough=s.pigment.a,metal=float(s.params.y)/255.;
    if(kind==7 || kind==17)return float4(color*max(1.,float(s.params.w)),1.);
    float3 n=normalize(s.n);
    float2 uv=coord(s);
    if(cue){
        uv=float2(s.local.z*1.14,atan2(s.local.y,s.local.x)*.02864789)*float(s.params.z)/48.;
        if(kind==14)color=lerp(float3(.0976,.0356,.0203),float3(.0307,.2345,.4125),tip.w);
    }
    float3 detail=.5;
    float gain=0.;
    float2 gx=ddx(uv),gy=ddy(uv);
    // Keep the wood sample behind the material gate even in the dedicated
    // path. This preserves the rounding of the original relief normal.
    [branch] if(woodFloor || (kind==1 && s.params.x==1) || kind==4){
        float4 wood=timber.SampleGrad(aniso,uv,gx*.801,gy*.801);
        detail=wood.rgb;
        color*=pow(max(0.,wood.a/.68),1.43);
        gain=.36;
    }else if(kind==2 || kind==3){
        float grain=fibre.SampleGrad(aniso,float3(uv,1.),gx*.801,gy*.801);
        float k=kind==2?1.7:1.;
        detail=leather.SampleGrad(aniso,uv*k,gx*(k*.847),gy*(k*.847)).rgb;
        gain=kind==2?1.46:.64;
        color*=grain/.68;
    }
    if(cue && kind==6){
        float grain=fibre.SampleBias(aniso,float3(uv,2.),-.32);
        detail=timber.SampleBias(aniso,uv,-.24).rgb;
        gain=.44;
        color*=grain/.78;
        float theta=atan2(s.local.y,s.local.x);
        float angle=acos(clamp(cos(6.*theta),-1.,1.))/6.;
        float taper=saturate((s.local.z-.529)/.268);
        float edge=angle-.376*taper,aa=max(.0001,.5*fwidth(edge));
        float enabled=smoothstep(.528,.532,s.local.z);
        float splice=(1.-smoothstep(-aa,aa,edge))*enabled;
        float wire=.021;
        float metalWire=(1.-smoothstep(max(0.,wire-aa),wire+aa,abs(edge)))*min(1.,wire/aa)*enabled;
        color=lerp(color,float3(.12,.032,.012)*(.3+grain),splice);
        color=lerp(color,float3(.89,.56,.20),metalWire);
        metal=lerp(metal,.78,metalWire);
    }
    if(gain>0.)rough=clamp(rough+(detail.b-(kind==2?.5:.42))*.52,.11,.98);
    if(woodFloor)n=normalize(n+float3((detail.r-.5)*.36,0.,(detail.g-.5)*.36));
    else if(gain>0.)n=reliefNormal(n,wp,uv,detail.rg,gain);
    float3 rgb=shade(wp,n,towardsEye(wp),color,rough,metal,lounge,woodFloor);
    if(lounge && (kind==1||kind==2)){
        float counter=exp(-6.*abs(wp.y-.204)-12.*abs(wp.z+3.57))*max(.0,n.z+.14);
        float booth=frac((wp.z+2.635)/1.59)*1.59-.795;
        float candle=exp(-6.*length(float3(abs(wp.x)-3.62,wp.y-.124,booth)));
        float edge=exp(-5.*abs(wp.y+.08)-4.*abs(wp.z+3.02));
        rgb+=float3(1.,.47,.127)*(counter*4.8+candle*11.+.54*edge)*color;
        rgb+=float3(.22,.065,.014)*candle*max(.0,n.y);
    }
    if(glass){
        float f=1.-abs(dot(n,towardsEye(wp)));
        rgb+=float3(.22,.14,.067)*f*f;
        opacity=.28+.36*f*f;
    }
    return float4(rgb,opacity);
}
float4 ps_frame(Surface s):SV_Target{return finishSurface(s,false,false,false,false,s.params.x);}
float4 ps_lounge(Surface s):SV_Target{return finishSurface(s,true,false,false,false,s.params.x);}
float4 ps_plain(Surface s):SV_Target{return finishSurface(s,true,false,false,false,0);}
float4 ps_wood(Surface s):SV_Target{return finishSurface(s,true,false,false,false,1);}
float4 ps_lamp(Surface s):SV_Target{return finishSurface(s,true,false,false,false,7);}
float4 ps_floor(Surface s):SV_Target{return finishSurface(s,false,true,false,false,4);}
float4 ps_glass(Surface s):SV_Target{return finishSurface(s,false,false,true,false,0);}
float4 ps_cue(Surface s):SV_Target{return finishSurface(s,false,false,false,true,s.params.x);}
float4 ps_art(Surface s):SV_Target{
    uint k=s.params.x-8;
    float2 p=float2(s.st.x,1.-s.st.y),uv;
    if(k==4)uv=float2(16.,1072.)+p*float2(2048.,512.);
    else if(k==5)uv=float2(2192.,1168.)+p*float2(768.,128.);
    else uv=float2(16.+float(k)*800.,16.)+p*float2(768.,1024.);
    float4 texel=artwork.Sample(aniso,uv/float2(3200.,1600.));
    clip(texel.a-.035);
    return float4(s.pigment.rgb*texel.rgb,texel.a);
}
