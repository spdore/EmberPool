#ifndef EMBER_STICK_H
#define EMBER_STICK_H
static double cubic(double a,double b,double x){return ease((x-a)/(b-a));}
static void pose_cue(void){
    Match *g=&play.game;
    Stroke s=play.stick;
    play.draw_cue=0;
    if(play.waiting || !(play.phase==AIMING||play.phase==THINKING||play.phase==STROKING) ||
       (play.phase==AIMING && play.time-play.last_chalk<1.18)){
        put4(gpu_data+24,0,4,0,0);put4(gpu_data+28,0,4,0,0);
        return;
    }
    double r=g->t.r,x=g->pos.x[0],z=g->pos.z[0],ex=sin(s.a),ez=cos(s.a);
    double right=s.side*r*.73,high=s.high*r*.73;
    double clearance=fmin(1.55,gap_to_edge(x,z,-ex,ez,&g->t));
    double lift=fmax(s.elev,atan2(.061-r-high,clearance));
    for(unsigned j=1;j<g->count;j++){
        if(g->off[j])continue;
        double u=g->pos.x[j]-x,v=g->pos.z[j]-z;
        double along=-ex*u+ez*v,side=u*ez+v*ex-right;
        if(along>0. && along<1.48 && fabs(side)<r+.014)
            lift=fmax(lift,atan2(sqrt(square(r+.014)-square(side))-high,along));
    }
    double len=sqrt(r*r-right*right-high*high)+play.pull,h=sin(lift),v=cos(lift);
    V3 axis=v3(-ex*v,h,ez*v);
    V3 tip=v3(x+ez*right+ex*h*high,r+v*high,z+ex*right-ez*h*high);
    tip=add3(tip,mul3(axis,len));
    put4(play.model,ez,0,ex,0);put4(play.model+4,ex*h,v,-ez*h,0);
    put3(play.model+8,axis);put3(play.model+12,tip);play.model[15]=1;
    V3 rel=lens.ortho?v3(0,1,0):unit3(sub3(lens.eye,v3(x,r,z)));
    double back=ez*rel.z-ex*rel.x;
    double aligned=cubic(.04,.34,back)*(1.-cubic(.04,.27,fabs(ez*rel.x+ex*rel.z)));
    double alpha=(1.-aligned*(1.-cubic(.025,.175,rel.y*v-back*h)))*cubic(.0008,.009,1.-dot3(axis,rel));
    put3(gpu_data+24,tip);gpu_data[27]=g->turn?1.f:(float)g->chalk;
    put3(gpu_data+28,add3(tip,mul3(axis,1.47)));gpu_data[31]=(float)alpha;
    // All later fades multiply this value by a factor in [0,1].
    play.draw_cue=gpu_data[31]>=.002f;
}
static V3 three(const float *p){return v3(p[0],p[1],p[2]);}
// Intersect the horizontal patch with the bottom of the frustum in world
// space. Dividing a corner behind the lens by the near distance would
// turn a thin shadow into a full-screen update at cushion height.
static Region visible_cloth(double x0,double x1,double z0,double z1){
    Region b=no_region();
    V3 edge=add3(mul3(lens.forward,1.+lens.shift),mul3(lens.up,lens.sy));
    double base=dot3(edge,lens.eye)-.00001;
    V3 v[]={v3(x0,0,z0),v3(x0,0,z1),v3(x1,0,z1),v3(x1,0,z0)};
    V3 a=v[3];
    double da=lens.ortho?1.:dot3(edge,a)-base;
    for(int i=0;i<4;i++){
        V3 p=v[i];
        double d=lens.ortho?1.:dot3(edge,p)-base;
        if(d>=0.)include_point(&b,p.x,0,p.z,0);
        if((da>=0.)!=(d>=0.)){
            V3 q=add3(a,mul3(sub3(p,a),da/(da-d)));
            include_point(&b,q.x,0,q.z,0);
        }
        a=p;da=d;
    }
    return b;
}
// ps_shaft blends black into finite binary16 RGB. For e >= 9.25 its
// alpha is <= .42*exp(-9.25), less than 0.083 of the gap to the previous
// representable value even at a binade boundary. No RGB component can
// change. Bound the radius over the whole interval, including its maximum.
static double shadow_radius(double low,double high){
    const double k=9.25;
    if(8.*low>=k)return 0.;
    double y=clampd(k/12.-.008/(3.*.26),low,high);
    return (.008+.26*y)*sqrt(fmax(0.,k-8.*y))+.00012;
}
static D3D12_RECT shadow_bounds(void){
    if(gpu_data[25]>=4.f)return (D3D12_RECT){0};
    Region b=no_region();
    const Table *t=&play.game.t;
    V3 p=three(gpu_data+24),axis=sub3(three(gpu_data+28),p);
    // Split perspective close-ups more finely because the apparent
    // width changes rapidly as the shaft crosses the lower frame edge.
    int parts=!lens.ortho && play.zoom<.75?24:8;
    V3 step=mul3(axis,1./parts);
    double len=sqrt(axis.x*axis.x+axis.z*axis.z);
    int tight=!temporal && scene_hdr==DXGI_FORMAT_R16G16B16A16_FLOAT && len>.005;
    double nx=tight?fabs(axis.z)/len:1.,nz=tight?fabs(axis.x)/len:1.;
    for(int i=0;i<parts;i++,p=add3(p,step)){
        V3 q=add3(p,step);
        double hi=fmax(p.y,q.y),lo=fmin(p.y,q.y);
        double k=tight?shadow_radius(lo,hi):4.5*(.008+.26*hi);
        if(!k)continue;
        // Inside the segment the shortest vector is perpendicular to the
        // projected axis. The two clamped ends still have circular caps.
        double cap=!tight?0.:!i?shadow_radius(p.y,p.y):i==parts-1?shadow_radius(q.y,q.y):0.;
        double rx=fmax(k*nx,cap)+.0001,rz=fmax(k*nz,cap)+.0001;
        double a=fmax(fmin(p.x,q.x)-rx,-t->w-.11),c=fmin(fmax(p.x,q.x)+rx,t->w+.11);
        double d=fmax(fmin(p.z,q.z)-rz,-t->l-.11),e=fmin(fmax(p.z,q.z)+rz,t->l+.11);
        if(a>c||d>e)continue;
        Region part=visible_cloth(a,c,d,e);
        if(cache.track)include_tiles(cache.shadow,footprint(part));
        b.x0=fmin(b.x0,part.x0);b.x1=fmax(b.x1,part.x1);
        b.y0=fmin(b.y0,part.y0);b.y1=fmax(b.y1,part.y1);
    }
    int x0=(int)limit(b.x0-3,0,gpu_w),x1=(int)limit(b.x1+4,0,gpu_w);
    int y0=(int)limit(b.y0-3,0,gpu_h),y1=(int)limit(b.y1+4,0,gpu_h);
    return (D3D12_RECT){x0,gpu_h-y1,x1,gpu_h-y0};
}
static void cue_shadow(D3D12_RECT box){
    if(box.left>=box.right||box.top>=box.bottom)return;
    D3D12_RECT screen={0,0,gpu_w,gpu_h};
    CMD(RSSetScissorRects,1,&box);
    draw(SHAFT,&deck->bed);
    CMD(RSSetScissorRects,1,&screen);
}
// The butt radius is 16 mm. Bound the whole shaft by its centre
// segment swept by an 18 mm sphere, including float interpolation error.
// In homogeneous coordinates the four sides of a projected ball are
// planes. A segment outside a plane at both ends cannot change opacity.
static V3 cue_local(const float *position){
    V3 q=sub3(three(position),lens.eye);
    return v3(dot3(lens.right,q),dot3(lens.up,q),dot3(lens.forward,q));
}
static int cue_outside(double a,double b,double az,double bz,double x,double depth,double r){
    double lo=x-r,hi=x+r;
    double p=a*depth,q=b*depth;
    double low=.018*(depth+fabs(lo)),high=.018*(depth+fabs(hi));
    return (p<lo*az-low && q<lo*bz-low) || (p>hi*az+high && q>hi*bz+high);
}
static int cue_occluders(V3 a,V3 b){
    const double near=fmin(a.z,b.z)-.018;
    const double r=gpu_data[22]*1.48+.0001;
    // The fragment fades completely by z=.19. Trim the axis only
    // beyond that plane plus the swept radius and a rounding guard.
    if(lens.ortho)a.z=b.z=1.;
    else if(a.z<.171)a=add3(a,mul3(sub3(b,a),(.171-a.z)/(b.z-a.z)));
    else if(b.z<.171)b=add3(b,mul3(sub3(a,b),(.171-b.z)/(a.z-b.z)));
    unsigned mask=0;
    for(int i=0;i<(int)gpu_data[32];i++){
        const float *ball=gpu_data+40+i*4;
        if(ball[3]<=0.f)continue;
        V3 p=cue_local(ball);
        if(p.z<.189 || p.z<near)continue;
        double z=lens.ortho?1.:p.z;
        if(!cue_outside(a.x,b.x,a.z,b.z,p.x,z,r) &&
           !cue_outside(a.y,b.y,a.z,b.z,p.y,z,r))mask|=1u<<i;
    }
    return mask;
}
static struct {
    float occluders,flash[4],chalk[4];
    D3D12_RECT rects[4];
    unsigned clear;
    int cue,pulse;
} effects;
static void plan_cue(void){
    effects.cue=0;
    if(!play.draw_cue)return;
    V3 a=cue_local(gpu_data+24),b=cue_local(gpu_data+28);
    if(fmax(a.z,b.z)<.172)return;
    if(cache.track){
        V3 tip=three(gpu_data+24),end=three(gpu_data+28);
        double u=a.z,v=b.z;
        if(v<.172)end=add3(tip,mul3(sub3(end,tip),(u-.172)/(u-v)));
        else if(u<.172)tip=add3(end,mul3(sub3(tip,end),(v-.172)/(v-u)));
        V3 step=mul3(sub3(end,tip),.125);
        for(int i=0;i<8;i++){
            Region b=no_region();
            include_point(&b,tip.x,tip.y,tip.z,.017);
            tip=add3(tip,step);
            include_point(&b,tip.x,tip.y,tip.z,.017);
            mark(b);
        }
    }
    effects.cue=1;
    effects.occluders=(float)cue_occluders(a,b);
}
static void cue_body(void){
    if(!effects.cue)return;
    constants(&effects.occluders,29,1);
    constants(play.model,0,16);
    draw(CUE,&geometry.cue);
}
// Bound the close-up in the same units as overlay() in details.hlsl.
// The 4-unit shaft leans left, dust never travels above the block, and
// all three share its slide. Allow for rotation, then round outwards.
static int chalk_depth(const float *info){
    double u=.5*info[0]*gpu_w,v=.5*info[1]*gpu_h,m=1.-info[3];
    double x=.20*gpu_w-u*2.5*m,y=.41*gpu_h-v*1.85*m;
    // Only the shaft extends below the dust. In that region its centre
    // follows x=y*tan(tilt), with a half-width of radius/cos(tilt).
    const double band[][3]={
        {-3.80,-2.31,-1.12},{-2.96,-2.06,-.74},
        {-2.12,-1.55,-.34},{-1.26,-1.45,.98+.36*m}
    };
    unsigned n=0;
    int bottom=(int)clampd(floor(y+v*band[0][0]-2),0,gpu_h);
    for(unsigned i=0;i<4;i++){
        int top=(int)clampd(i==3?ceil(y+v*(.98+.68*m)+2):floor(y+v*band[i+1][0]),0,gpu_h);
        int left=(int)clampd(floor(x+u*band[i][1]-2),0,gpu_w);
        int right=(int)clampd(ceil(x+u*band[i][2]+2),0,gpu_w);
        if(left<right && bottom<top){
            effects.rects[n++]=(D3D12_RECT){left,gpu_h-top,right,gpu_h-bottom};
            mark((Region){left,bottom,right,top});
        }
        bottom=top;
    }
    return n;
}
static void plan_chalk(void){
    effects.clear=0;
    double t=play.time-play.last_chalk;
    if(t>=1.2||play.phase!=AIMING)return;
    float k=(float)fmin(screen_w/7.8,screen_h/5.2);
    float info[]={2.f*k/screen_w,2.f*k/screen_h,t,ease(t/.19)*(1.-ease((t-.925)/.275))};
    memcpy(effects.chalk,info,sizeof info);
    effects.clear=chalk_depth(info);
}
static void chalk_overlay(void){
    if(!effects.clear)return;
    CMD(ClearDepthStencilView,descriptor(&dsvs,depth_target),D3D12_CLEAR_FLAG_DEPTH,1.f,0,effects.clear,effects.rects);
    cache.depth_dirty=1;
    constants(effects.chalk,20,4);
    float block=0;
    constants(&block,28,1);draw(RUB,&geometry.tip);
    block=1;
    constants(&block,28,1);draw(RUB,&geometry.chalk);
    quads(DUST,96);
}
static void plan_flash(void){
    effects.pulse=0;
    Match *g=&play.game;
    Shot *s=&g->shot;
    int ready=play.phase==AIMING&&play.stick.skill;
    if(!ready && (play.phase!=ROLLING||!s->triggered))return;
    int id=ready?play.stick.skill:s->skill;
    double progress=ready?-1.:(s->steps-s->triggered)*DT/(id==3?1.8:.58);
    if(progress>1.)return;
    double x=ready?g->pos.x[0]:s->centre.x,z=ready?g->pos.z[0]:s->centre.z;
    if(!ready && id==3 && !g->off[s->hit]){x=g->pos.x[s->hit];z=g->pos.z[s->hit];}
    float param[]={x,z,id,progress};
    effects.pulse=1;
    memcpy(effects.flash,param,sizeof param);
    Region b=no_region();
    include_flat(&b,x,.0011,z,ready?g->t.r*1.85:id==1?.38:id==3?.26:.185);
    mark(b);
}
static void skill_flash(void){
    if(!effects.pulse)return;
    constants(effects.flash,24,4);
    quads(PULSE,1);
}
#endif
