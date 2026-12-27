#ifndef EMBER_BOUNDS_TEST_H
#define EMBER_BOUNDS_TEST_H
// Exercise the real view and footprint code without touching the GPU.
static uint32_t mask_rng=56555357;
static double mask_random(void){
    mask_rng=mask_rng*1664525u+1013904223u;
    return (double)mask_rng/4294967296.;
}
static unsigned tested_samples[3];
static void check_sample(const TileMask mask,V3 p,int layer,unsigned view){
    V3 q=sub3(p,lens.eye);
    double z=dot3(lens.forward,q);
    if(z<=.012 || z>24.)return;
    double d=lens.ortho?1.:1./z;
    double x=.5*gpu_w*(1.+lens.sx*dot3(lens.right,q)*d);
    double y=.5*gpu_h*(1.+lens.shift+lens.sy*dot3(lens.up,q)*d);
    if(x<0.||x>=gpu_w||y<0.||y>=gpu_h)return;
    // Include the neighbouring filter taps two HDR samples away.
    int x0=(int)fmax(0.,x-2)/TILE,x1=(int)fmin(gpu_w-1.,x+2)/TILE;
    int y0=(int)fmax(0.,y-2)/TILE,y1=(int)fmin(gpu_h-1.,y+2)/TILE;
    for(int j=y0;j<=y1;j++)for(int i=x0;i<=x1;i++)
        if(!(mask[j][i>>6]&(UINT64_C(1)<<(i&63))))
            fatal("Missing layer %d in view %u at %.4f,%.4f tile %d,%d",layer,view,x,y,i,j);
    tested_samples[layer]++;
}
static void test_bounds(void){
    const int sizes[][2]={{2394,1446},{3840,2160},{5120,2880},{7680,4320},{6880,2880},{2500,3130}};
    for(unsigned i=0;i<3600;i++){
        const int *size=sizes[i%COUNT(sizes)];
        gpu_w=size[0];gpu_h=size[1];
        cache.cols=(gpu_w+TILE-1)/TILE;
        cache.rows=(gpu_h+TILE-1)/TILE;
        cache.track=1;
        init_table(&play.game.t,(i/6)&1);
        const Table *t=&play.game.t;
        double r=t->r,x=(2.*mask_random()-1.)*t->w,z=(2.*mask_random()-1.)*t->l;
        double yaw=mask_random()*TAU,pitch=.07+mask_random()*1.46,cs=cos(pitch),sn=sin(pitch);
        double angle=mask_random()*TAU,lift=1.51*mask_random(),rise=1.47*sin(lift);
        double dx=cos(angle)*1.47*cos(lift),dz=sin(angle)*1.47*cos(lift);
        V3 dir=v3(sin(yaw)*cs,-sn,-cos(yaw)*cs);
        play.zoom=mask_random()*1.22+.275;
        double dist=.26+1.46*mask_random(),ratio=(double)gpu_w/gpu_h;
        V3 origin=add3(v3(x,r,z),v3(.18*mask_random()-.09,0.,.18*mask_random()-.09));
        if(i%7==0)projection(v3(x,2.65,z),v3(0,-1,0),v3(-1,0,0),.3+mask_random(),ratio,1,0.);
        else projection(sub3(origin,mul3(dir,dist)),dir,v3(0,1,0),.23+.3*mask_random(),ratio,0,.4*mask_random()-.2);
        gpu_data[22]=(float)r;gpu_data[32]=1;
        put4(gpu_data+40,x,r,z,r);
        locate_balls();
        memset(cache.mask,0,sizeof cache.mask);
        mark_balls(cache.live);
        put4(gpu_data+24,x,r,z,1.);
        put4(gpu_data+28,x+dx,r+rise,z+dz,1.);
        memset(cache.shadow,0,sizeof cache.shadow);
        shadow_bounds();
        for(int j=0;j<162;j++){
            double a=TAU*j/162.,u=cos(a),v=sin(a);
            double h=mask_random()*2.-1.,b=r*sqrt(1.-h*h);
            check_sample(cache.mask,v3(x+u*b,r+h*r,z+v*b),0,i);
            double radius=3.287*r*(j%2?1.:sqrt(mask_random()));
            check_sample(cache.mask,v3(x+u*radius,.00015,z+v*radius),1,i);
            double along=j%5==0?0.:j%5==1?1.:mask_random(),y=r+rise*along;
            if(8.*y>=9.24)continue;
            double reach=(.008+.26*y)*sqrt(9.24-8.*y)*(j%3?1.:mask_random());
            double phi=along==0.||along==1.?a:angle+(j%2?1.:-1.)*PI*.5;
            double px=x+along*dx+reach*cos(phi),pz=z+along*dz+reach*sin(phi);
            if(fabs(px)>t->w+.101 || fabs(pz)>t->l+.101)continue;
            double s=clampd(((px-x)*dx+(pz-z)*dz)/(dx*dx+dz*dz),0.,1.);
            double cy=r+rise*s;
            if(cy*8.+distance2(px-x-dx*s,pz-z-dz*s)/square(.008+cy*.26)>9.25)continue;
            check_sample(cache.shadow,v3(px,0.,pz),2,i);
        }
    }
    for(int i=0;i<3;i++)if(tested_samples[i]<100000)fatal("Insufficient coverage samples");
    log_line("3600 projected views passed: %u sphere, %u contact, %u shaft samples",
             tested_samples[0],tested_samples[1],tested_samples[2]);
}
#endif
