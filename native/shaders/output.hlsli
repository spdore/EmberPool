float3 film(float3 c){
    const float3x3 inputSpace={
      .59719,.35458,.04823, .076,.90834,.01566, .0284,.13383,.83777};
    const float3x3 outputSpace={
      1.60475,-.53108,-.07367, -.10208,1.10813,-.00605, -.00327,-.07276,1.07602};
    float3 v=mul(inputSpace,c*1.716667);
    float3 curved=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.432951)+.238081);
    float3 rgb=saturate(mul(outputSpace,curved));
    return lerp(rgb*12.92,1.055*pow(rgb,.41666667)-.055,step(.0031308,rgb));
}
float4 finishPixel(Full input,float3 c,float3 surround){
    float3 bound=.18*c+.0004,delta=c-surround;
    float edge=length(delta)/(length(c)+length(surround)+.0001);
    c+=clamp(lerp(.19,-.12,smoothstep(.06,.28,edge))*delta,-bound,bound);
    float noise=frac(52.982*frac(dot(input.pos.xy,float2(.06711,.005837))));
    float3 scene=film(max(c,0.))+(noise-.5)/255.;
    if(canvas.z>0.){
        float4 ui=hud.Load(int3(int2(input.pos.xy),0));
        scene=scene*(1.-ui.a)+ui.rgb;
    }
    return float4(scene,1.);
}
struct Restore {float4 color:SV_TARGET;float depth:SV_DEPTH;};
