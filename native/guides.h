#ifndef EMBER_GUIDES_H
#define EMBER_GUIDES_H
static int contact_halt;
static void halt_line(int type,double v,double x){(void)type;(void)v;(void)x;contact_halt=1;}
static void arc_line(Lines *a,double x,double z,double r,double w,double arc,double opacity){
    double u=x+r,v=z;
    for(int i=1;i<=128;i++){
        double t=arc*i/128,p=x+r*cos(t),q=z+r*sin(t);
        segment(a,u,v,p,q,.002,w,opacity,1);u=p;v=q;
    }
}
static void sight_lines(Lines *a,Lines *top){
    const Match *g=&play.game;
    double x=g->pos.x[0],z=g->pos.z[0],r=g->t.r,w=g->t.w,b=g->t.baulk;
    if(play.phase==PLACING){
        arc_line(a,x,z,1.35*r,.003,TAU,1.);
        if(g->hand==IN_D){
            arc_line(a,0,b,.29,.004,PI,.95);segment(a,-.292,b,.292,b,.002,.003,.95,1);
            segment(a,0,b,0,0,.001,-.292,.16,1);
        }else if(g->hand==KITCHEN)segment(a,-w,b,w,b,.002,.003,.95,1);
        return;
    }
    if(!settings.guide || !g->chalk)return;
    double reach=g->t.l*g->chalk,dx=0,dz=0;
    int hit=0;
    if(play.stick.elev>0){
        Match preview=*g;
        Stroke s=play.stick;
        s.skill=0;
        preview.rotate=NULL;preview.event=NULL;
        if(!shoot(&preview,s))return;
        contact_halt=0;
        preview.event=halt_line;
        double travel=0.;
        for(int i=1;i<=1200;i++){
            int stop=!tick(&preview,1)||contact_halt||i==1200;
            if(i%9&&!stop)continue;
            double u=preview.off[0]?preview.drop[0].x:preview.pos.x[0],v=preview.off[0]?preview.drop[0].z:preview.pos.z[0];
            double d=length2(u-x,v-z);
            if(d>0.){
                double t=fmin(1.,(reach+r-travel)/d);
                segment(a,x,z,x+(u-x)*t,z+(v-z)*t,r,.003,.84,0);
            }
            travel+=d;
            if(stop || travel>=reach+r)break;
            x=u;z=v;
        }
        if(preview.shot.hit && travel<=reach+1.e-9){
            hit=preview.shot.hit;
            double k=fmax(1.e-8,length2(preview.vx[hit],preview.vz[hit]));
            dx=preview.vx[hit]/k;dz=preview.vz[hit]/k;
        }
    }else{
        Hit h=trace(g,play.stick.a);
        double d=r+fmin(h.dist,reach),u=sin(play.stick.a),v=-cos(play.stick.a);
        segment(a,x+r*u,z+r*v,x+d*u,z+d*v,r,.003,.84,0);
        if(h.id&&h.dist<=reach+1.e-9){
            hit=h.id;dx=(g->pos.x[hit]-h.x)/(2*r);dz=(g->pos.z[hit]-h.z)/(2*r);
        }
    }
    if(hit){
        x=g->pos.x[hit];z=g->pos.z[hit];
        double d=fmin(5*r,gap_to_edge(x,z,dx,dz,&g->t));
        if(d>r)segment(top,x+r*dx,z+r*dz,x+d*dx,z+d*dz,r,.0036,.95,legal(g,g->number[hit],on_ball(g))?1:3);
    }
}
static void mark_strips(Lines a){
    if(!a.n)return;
    if(cache.track){
        if(a.n>512)mark_all();
        else for(unsigned i=0;i<a.n;i++){
            Strip l=a.p[i];
            if(l.w<0){
                Region b=no_region();
                include_flat(&b,l.x,l.h,l.z,-l.w);
                mark(b);
                continue;
            }
            int n=1+(int)(6*fmax(fabs(l.u-l.x),fabs(l.v-l.z)));
            double dx=(l.u-l.x)/n,dz=(l.v-l.z)/n;
            for(int j=0;j<n;j++){
                Region b=no_region();
                include_point(&b,l.x+j*dx,l.h,l.z+j*dz,l.w);
                include_point(&b,l.x+(j+1)*dx,l.h,l.z+(j+1)*dz,l.w);
                mark(b);
            }
        }
    }
}
// The sparse snapshot needs the footprint before the first dynamic draw.
// Run the aiming simulation exactly once and keep its original draw order.
static struct {
    Strip segments[260],last;
    Lines main,top,path;
} guides;
static void plan_guides(void){
    guides.main=(Lines){.p=guides.segments};
    guides.top=(Lines){.p=&guides.last};
    guides.path=(Lines){0};
    if(play.phase!=PLACING && play.phase!=AIMING)return;
    sight_lines(&guides.main,&guides.top);
    if(play.phase==AIMING && play.paths)guides.path=sim.published;
    if(cache.track){
        mark_strips(guides.main);mark_strips(guides.path);mark_strips(guides.top);
    }
}
static void draw_guides(void){
    draw_dynamic(PATH,guides.main.p,guides.main.n);
    draw_dynamic(PATH,guides.path.p,guides.path.n);
    if(guides.top.n){
        target(color_target,-1,gpu_w,gpu_h,0);
        draw_dynamic(TOP_PATH,guides.top.p,guides.top.n);
        target(color_target,depth_target,gpu_w,gpu_h,0);
    }
}
#endif
