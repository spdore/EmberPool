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
    play.draw_cue=alpha>.001;
}
static V3 three(const float *p){return v3(p[0],p[1],p[2]);}
static void cue_shadow(void){
    if(gpu_data[25]>=4.f)return;
    // The shaft casts a Gaussian footprint on the cloth, cut at <1/2^24.
    Region b=no_region();
    const Table *t=&play.game.t;
    for(int i=0;i<2;i++){
        V3 p=three(gpu_data+24+4*i);
        double k=4.5*(.008+.26*p.y);
        double a=limit(p.x-k,-t->w-.04,t->w+.04),c=limit(p.x+k,-t->w-.04,t->w+.04);
        double d=limit(p.z-k,-t->l-.04,t->l+.04),e=limit(p.z+k,-t->l-.04,t->l+.04);
        include_point(&b,a,0,d,0);include_point(&b,a,0,e,0);
        include_point(&b,c,0,d,0);include_point(&b,c,0,e,0);
    }
    int x0=(int)limit(b.x0-3,0,gpu_w),x1=(int)limit(b.x1+4,0,gpu_w);
    int y0=(int)limit(b.y0-3,0,gpu_h),y1=(int)limit(b.y1+4,0,gpu_h);
    if(x0>=x1||y0>=y1)return;
    D3D12_RECT box={x0,gpu_h-y1,x1,gpu_h-y0},screen={0,0,gpu_w,gpu_h};
    CMD(RSSetScissorRects,1,&box);
    draw(SHAFT,&deck->bed);
    CMD(RSSetScissorRects,1,&screen);
    mark(b);
}
static void cue_body(void){
    if(!play.draw_cue)return;
    if(cache.track){
        V3 tip=three(gpu_data+24),end=three(gpu_data+28);
        double u=dot3(sub3(tip,lens.eye),lens.forward),v=dot3(sub3(end,lens.eye),lens.forward);
        if(u<.172 && v<.172)return;
        if(v<.172)end=add3(tip,mul3(sub3(end,tip),(u-.172)/(u-v)));
        else if(u<.172)tip=add3(end,mul3(sub3(tip,end),(v-.172)/(v-u)));
        Region b=no_region();
        include_point(&b,tip.x,tip.y,tip.z,.017);
        include_point(&b,end.x,end.y,end.z,.017);
        mark(b);
    }
    constants(play.model,0,16);
    draw(CUE,&geometry.cue);
}
static void chalk_overlay(void){
    double t=play.time-play.last_chalk;
    if(t>=1.2||play.phase!=AIMING)return;
    float k=(float)fmin(screen_w/7.8,screen_h/5.2);
    float info[]={2.f*k/screen_w,2.f*k/screen_h,t,ease(t/.19)*(1.-ease((t-.925)/.275))};
    CMD(ClearDepthStencilView,descriptor(&dsvs,depth_target),D3D12_CLEAR_FLAG_DEPTH,1.f,0,0,NULL);
    constants(info,20,4);
    float block=0;
    constants(&block,28,1);draw(RUB,&geometry.tip);
    block=1;
    constants(&block,28,1);draw(RUB,&geometry.chalk);
    quads(DUST,96);
    if(cache.track)memset(cache.mask,1,(size_t)cache.rows*MAX_COLS);
}
static void skill_flash(void){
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
    constants(param,24,4);
    quads(PULSE,1);
    Region b=no_region();
    include_flat(&b,x,.0011,z,ready?g->t.r*1.85:id==1?.38:id==3?.26:.185);
    mark(b);
}
#endif
