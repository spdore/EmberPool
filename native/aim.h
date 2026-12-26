#ifndef EMBER_AIM_H
#define EMBER_AIM_H
#include "physics.h"
typedef struct {double dist,x,z,reflection;int id,bank;} Hit;
typedef struct {double a,p,cost;} Option;
typedef struct {Stroke stroke;Point2 cue;} Plan;
static inline double direction(double x,double z){return atan2(x,-z);}
static Hit trace(const Match *g,double a){
    double x=sin(a),z=-cos(a),r=g->t.r,ox=g->pos.x[0],oz=g->pos.z[0];
    Hit h={.dist=8};
    for(unsigned i=1;i<g->count;i++){
        if(g->off[i])continue;
        double u=g->pos.x[i]-ox,v=g->pos.z[i]-oz,t=x*u+z*v,d=x*v-z*u;
        if(t<=0||fabs(d)>=2*r)continue;
        t-=sqrt(4*r*r-d*d);
        if(t<h.dist){h.dist=fmax(0.,t);h.id=i;}
    }
    for(int i=0;i<20;i++){
        const Segment *q=g->t.rails+i;
        double scale=1./sqrt(q->d2),nx=q->vz*scale,nz=-q->vx*scale,k=x*nx+z*nz;
        if(fabs(k)<1.e-8)continue;
        double t=((q->x-ox)*nx+(q->z-oz)*nz-copysign(r,k))/k;
        if(t<0.||t>h.dist)continue;
        double d=((ox+t*x-q->x)*q->vx+(oz+t*z-q->z)*q->vz)/q->d2;
        if(d>=0.&&d<=1.){
            h.dist=t;h.id=0;h.bank=1;h.reflection=direction(x-2*k*nx,z-2*k*nz);
        }
    }
    for(int i=0;i<6;i++){
        const Pocket *p=g->t.pockets+i;
        double u=p->x-ox,v=p->z-oz,t=x*u+z*v,d=x*v-z*u;
        if(t>0&&fabs(d)<p->r&&t<h.dist){h.dist=t;h.id=h.bank=0;}
    }
    h.x=ox+x*h.dist;h.z=oz+z*h.dist;
    return h;
}
static int corridor(const Match *g,unsigned i,const Pocket *p){
    double a=g->pos.x[i],b=g->pos.z[i],x=p->x-a,z=p->z-b,d=distance2(x,z);
    for(unsigned j=1;j<g->count;j++){
        if(i==j||g->off[j])continue;
        double u=g->pos.x[j]-a,v=g->pos.z[j]-b,t=limit((u*x+v*z)/d,0.,1.);
        if(distance2(u-t*x,v-t*z)<square(1.99*g->t.r))return 0;
    }
    return 1;
}
// Keep only the lowest-cost options used by the search. Stable insertion
// preserves the original order for equal-cost bank shots.
#define N_OPTIONS 27
static void consider(Option *o,int *n,Option a){
    if(!isfinite(a.a)||!isfinite(a.cost))return;
    int i=*n;
    if(i==N_OPTIONS){
        if(o[i-1].cost<=a.cost)return;
        --i;
    }else ++*n;
    while(i && o[i-1].cost>a.cost){
        o[i]=o[i-1];
        --i;
    }
    o[i]=a;
}
static int options(const Match *g,Option *o){
    int count=0,on=on_ball(g),sn=snooker(g);
    double r=g->t.r,qx=g->pos.x[0],qz=g->pos.z[0];
    if(g->opening){
        o[0]=(Option){sn?direction(-.088-qx,-1.13-qz):direction(-qx,-g->t.l*.5-qz),sn?.47:.99,0.};
        return 1;
    }
    for(unsigned i=1;i<g->count;i++) {
        if(g->off[i]||!legal(g,g->number[i],on))continue;
        double bx=g->pos.x[i],bz=g->pos.z[i],dx=bx-qx,dz=bz-qz,aim=direction(dx,dz),d=length2(dx,dz);
        const double offsets[]={0,-.68,.68,-.92,.92};
        for(int j=0;j<5;j++){
            double h=offsets[j],a=aim+asin(limit(h*2*r/d,-1.,1.));
            if(trace(g,a).id==(int)i)consider(o,&count,(Option){a,.49,10+d+fabs(h)});
        }
        for(int j=0;j<6;j++){
            const Pocket *p=g->t.pockets+j;
            if(!corridor(g,i,p))continue;
            double u=p->x-bx,v=p->z-bz,span=length2(u,v);
            u/=span;v/=span;
            double x=dx-2*r*u,z=dz-2*r*v,t=length2(x,z),k=(u*x+v*z)/t;
            if(k<.22)continue;
            double a=direction(x,z);
            if(trace(g,a).id!=(int)i)continue;
            double power=limit(pow((sqrt(.5*t+(.47*span+.48)/square(k))*1.34-.14)/6.55,.746),.23,.86);
            consider(o,&count,(Option){a,power,t+span*.55+2.*(1.-k)+(p->z==0?fabs(v):0)-.06*g->number[i]*sn});
        }
    }
    if(count)return count;
    for(unsigned i=1;i<g->count;i++){
        if(g->off[i]||!legal(g,g->number[i],on))continue;
        double x=g->pos.x[i],z=g->pos.z[i];
        for(int a=-1;a<=1;a+=2){
            consider(o,&count,(Option){direction(2*a*(g->t.w-r)-x-qx,z-qz),.6,20});
            consider(o,&count,(Option){direction(x-qx,2*a*(g->t.l-r)-z-qz),.6,20});
        }
    }
    return count;
}
static int choose_power(const Match *g){
    if(!arcade(g))return 0;
    const int priority[]={3,2,4,1};
    if(g->opening&&available(g,1))return 1;
    for(int j=0;j<4;j++)if(available(g,priority[j]))return priority[j];
    return 0;
}
static uint32_t random32(uint32_t *s){
    uint32_t n=*s;
    n^=n<<13;n^=n>>17;n^=n<<5;
    return *s=n;
}
static double uniform01(uint32_t *s){return random32(s)*(1./4294967296.);}
static Plan plan_shot(const Match *src,uint32_t *seed){
    Match g=*src;
    g.rotate=NULL;g.event=NULL;
    Option o[N_OPTIONS];
    double x=g.pos.x[0],z=g.pos.z[0];
    if(g.hand&&!g.opening){
        double best=1.e9;
        for(int i=0;i<48;i++){
            double u=(uniform01(seed)-.5)*(g.hand==IN_D?.51:1.1);
            double v=g.hand==ANYWHERE?(uniform01(seed)-.5)*2.3:g.t.baulk+uniform01(seed)*.25;
            if(!valid_point(&g,u,v,0,g.hand))continue;
            move_ball(&g,0,u,v);
            double cost=options(&g,o)?o[0].cost:30.;
            if(cost<best){best=cost;x=u;z=v;}
        }
        move_ball(&g,0,x,z);
    }
    int n=options(&g,o),skill=choose_power(&g);
    Stroke best={.a=0,.p=.43,.skill=skill};
    if(g.opening){
        best.a=o[0].a+(uniform01(seed)-.5)*.008;
        best.p=o[0].p;
    }else{
        double value=-1.e8;
        for(int i=0;i<n*3&&i<N_OPTIONS;i++){
            Option a=o[i%n];
            a.a+=(uniform01(seed)-.5)*.009+(a.cost>=20?(uniform01(seed)-.5)*.09:0.);
            a.p=limit(a.p*(.95+uniform01(seed)*.22),.03,1.);
            Match sim=g;
            Stroke trial={.a=a.a,.p=a.p,.skill=skill};
            if(!shoot(&sim,trial))continue;
            while(tick(&sim,0)){}
            settle(&sim);
            double score=(sim.win>=0?(sim.win==g.turn?100:-100):sim.foul?-20:
                sim.keep?10+sim.score[g.turn]-g.score[g.turn]:0)-.08*a.cost;
            if(score>value){value=score;best=trial;}
            if(value>9.&&i>=2)break;
        }
        best.a+=(uniform01(seed)-.5)*.012;
    }
    return (Plan){best,{x,z}};
}
#endif
