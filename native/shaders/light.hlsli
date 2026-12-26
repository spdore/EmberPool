// Fixed lamp positions. The colour and gloss of the finish are independent.
float3 lamp(float3 n,float3 v,float3 f0,float alpha,float3 l,float3 energy,inout float3 diffuse) {
    float nl=saturate(dot(n,l));
    diffuse+=nl*energy;
    float3 h=normalize(l+v);
    float nh=saturate(dot(n,h)),nv=max(.05,dot(n,v));
    float a2=alpha*alpha;
    float d=nh*nh*(a2-1.)+1.;
    float vis=nl*(nv*(1.-alpha)+alpha)+nv*(nl*(1.-alpha)+alpha);
    float3 fres=lerp(f0,1.,fifth(1.-saturate(dot(v,h))));
    return energy*fres*(.5*nl*a2/max(.000001,d*d*vis));
}
float3 spot(float3 n,float3 v,float3 f0,float alpha,float3 delta,float3 hue,float range2,inout float3 diffuse) {
    float r2=dot(delta,delta);
    if(r2>=range2)return 0.;
    float3 energy=hue*(sq(1.-sq(r2/range2))*pow(max(.01,r2),-.8));
    return lamp(n,v,f0,alpha,delta*rsqrt(max(.0001,r2)),energy,diffuse);
}
float3 shade(float3 p,float3 n,float3 v,float3 color,float rough,float metal,bool lounge,bool floorboards) {
    float3 f0=lerp(.04,color,metal);
    float alpha=rough*rough;
    float3 diffuse=lerp(float3(.073,.040,.027),float3(.153,.132,.115),.5+.5*n.y);
    float3 spec=lamp(n,v,f0,alpha,float3(.408248,.816497,-.408248),float3(.1655,.1484,.122),diffuse);
    spec+=spot(n,v,f0,alpha,float3(0.,1.88,0.)-p,float3(1.91,1.744,1.484),16.81,diffuse);
    if(lounge){
        if(p.z< -1.55){
            [unroll]for(int i=-1;i<=1;i++)
                spec+=spot(n,v,f0,alpha,float3(float(i)*2.5,1.31,-4.041)-p,float3(.796,.342,.078),6.2001,diffuse);
        }else if(p.z>.15){
            spec+=spot(n,v,f0,alpha,float3(0.,1.526,4.15)-p,float3(.914,.472,.163),16.,diffuse);
        }
        float side=sign(p.x);
        spec+=spot(n,v,f0,alpha,float3(side*4.12,1.7,0.)-p,
            side>0.?float3(.152,.337,.668):float3(.668,.213,.052),16.,diffuse);
    }
    float3 bounce=float3(.062,.035,.021);
    if(floorboards){
        float3 indirect=baked.Sample(aniso,clamp(p.xz*float2(1.,-1.)/10.4+.5,.001,.999)).rgb;
        diffuse=.16*(diffuse+bounce)+sq(1.893)*indirect*indirect;
        bounce=0.;
        spec*=.74;
    }
    [branch] if(state.w<.5){
        float3 env=studio.SampleLevel(clampLinear,reflect(-v,n)*float3(1,-1,1),clamp(2.7+8.5*rough,1.,9.)).rgb;
        env=env/(1.+env*.68);
        float edge=fifth(1.-saturate(dot(n,v)));
        spec+=env*(f0*(.8+.95*metal)+.32*edge*(1.-rough));
        spec+=metal*color*lerp(float3(.095,.047,.023),float3(.24,.195,.146),n.y*.5+.5);
    }
    return color*(diffuse+bounce)*(1.-.9*metal)+spec;
}
