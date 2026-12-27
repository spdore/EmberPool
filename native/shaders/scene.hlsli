// Root 0: 19 x 64-byte lines shared by every pass. Coordinates are metres.
// Root 1: draw constants updated in the command stream. Slots never alias.
cbuffer Scene : register(b0) {
    float4 eye, rightAxis, upAxis, front, lens;
    float4 bed, tip, butt, state, theme;
    float4 balls[22], dyes[22], spins[22];
};
cbuffer Draw : register(b1) {
    column_major float4x4 model;
    float4 canvas, config, pulse, impact;
};
#ifdef EMBER_MULTI
Texture2DMS<float4,4> source : register(t0);
#else
Texture2D<float4> source : register(t0);
#endif
Texture2D<float4> timber : register(t1);
Texture2DArray<float> fibre : register(t2);
Texture2D<float4> weave : register(t3);
Texture2D<float4> leather : register(t4);
Texture2D<float4> resin : register(t5);
TextureCube<float4> studio : register(t6);
Texture2D<float4> baked : register(t7);
Texture2D<float4> labels : register(t8);
Texture2D<float4> artwork : register(t9);
Texture2D<float4> digits : register(t10);
Texture2D<float4> noiseField : register(t11);
Texture2D<float4> scars : register(t12);
Texture2D<float4> hud : register(t13);
#ifdef EMBER_MULTI
Texture2DMS<float4,4> cacheRGB : register(t14);
Texture2DMS<float,4> cacheZ : register(t15);
#else
Texture2D<float4> cacheRGB : register(t14);
Texture2D<float> cacheZ : register(t15);
#endif
#ifdef EMBER_TEMPORAL
Texture2D<float4> hdrFrame : register(t16);
Texture2D<float> depthFrame : register(t17);
Texture2D<float4> previousFrame : register(t18);
#else
Texture2DArray<float4> pyramid : register(t16);
#endif
SamplerState aniso : register(s0);
SamplerState clampLinear : register(s1);
SamplerState wrapLinear : register(s2);

float sq(float v) { return v*v; }
float fifth(float v) {float q=v*v;return q*q*v;}
float3 linearColor(float3 v) {
    return lerp(v/12.92,pow(max(0.,(v+.055)/1.055),2.4),step(.04045,v));
}
float3 viewSpace(float3 p) {
    float3 v=p-eye.xyz;
    return float3(dot(v,rightAxis.xyz),dot(v,upAxis.xyz),dot(v,front.xyz));
}
float3 viewToWorld(float3 p) {return p.x*rightAxis.xyz+p.y*upAxis.xyz+p.z*front.xyz;}
float3 towardsEye(float3 p) {return eye.w>.5?-front.xyz:normalize(eye.xyz-p);}
float4 clipSpace(float3 v) {
    float w=lerp(v.z,1.,eye.w);
    return float4(v.xy*lens.xy+float2(rightAxis.w,upAxis.w)*w,.5*(w+v.z*lens.z+lens.w),w);
}
float4 project(float3 p) {return clipSpace(viewSpace(p));}
float2 corner(uint i) {return float2(i&1,i>>1)*2.-1.;}
struct Vertex {
    float3 p:POSITION;
    float4 n:NORMAL;
    float2 uv:TEXCOORD0;
    float4 color:COLOR0;
    uint4 surface:TEXCOORD1;
};
struct Instance {
    float4 base:TEXCOORD2;
    float4 size:TEXCOORD3;
    float4 ink:COLOR1;
    uint4 finish:TEXCOORD4;
};
struct Stamp {
    float4 a:POSITION;
    float4 b:TEXCOORD0;
};
struct Full {
    float4 pos:SV_POSITION;
    float2 st:TEXCOORD0;
};
