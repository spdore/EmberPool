#ifndef EMBER_PHYSICS_H
#define EMBER_PHYSICS_H
#include "kernel.h"

#define DT (1./360.)
#define MAX_BALLS 22
#define MAX_POTS 22
#define STEPS_LIMIT (22*360)
#define ANGLE_LIMIT (76.*3.141592653589793/180.)

enum Mode {CLASSIC,ARCADE,SNOOKER};
enum FreeBall {IN_PLAY,ANYWHERE,KITCHEN,IN_D};
enum Event {STRIKE,TAP,CUSHION,POCKET,POWER,CHALK,CLICK};
enum Notice {SILENT,SCRATCH,MISS,WRONG,WRONG_POT,BREAK_FOUL,NO_RAIL,RESPOT,TIE_BLACK};
typedef struct {double x,z;} Point2;
typedef struct {double x,z,vx,vz,d2;} Segment;
typedef struct {double x,z,r;} Pocket;
typedef struct {double a,p,side,high,elev;int skill;} Stroke;
typedef struct {
    double w,l,r,baulk,gap,side;
    Segment rails[20];
    Pocket pockets[6];
} Table;
typedef struct {
    int first,hit,on,skill,steps,pots[MAX_POTS],count;
    unsigned rails,sweep;
    Point2 centre;
    int triggered;
} Shot;
typedef struct {
    Positions pos;
    double vx[24],vz[24],rx[24],rz[24],spin[24];
    Point2 spawn[24],drop[24];
    uint8_t number[24],off[24];
    unsigned count;
    Table t;
    Shot shot;
    enum Mode mode;
    enum FreeBall hand;
    int turn,score[2],group[2],target,opening,win,streak,uses[2],energy[2],cool[2][5];
    int foul,keep,penalty,notice;
    double chalk;
    Pairs pairs;
    MovingPairs moving;
    void (*event)(int type,double energy,double x);
    void (*rotate)(int i,double rx,double rz,double spin);
} Match;
static const uint8_t price[]={0,3,2,2,1},recovery[]={0,2,2,1,1};
static inline double limit(double v,double a,double b){return v<a?a:v>b?b:v;}
static inline double square(double v){return v*v;}
static inline double distance2(double x,double z){return x*x+z*z;}
static inline double length2(double x,double z){return sqrt(distance2(x,z));}
static inline int in_group(int n){return n==8?2:n>8;}
static inline int snooker(const Match *g){return g->mode==SNOOKER;}
static inline int arcade(const Match *g){return g->mode==ARCADE;}
static inline void event(const Match *g,int id,double v,double x){if(g->event)g->event(id,v,x);}
static inline int remaining(const Match *g,int c){
    int n=0;
    for(unsigned i=1;i<g->count;i++)n+=!g->off[i] && in_group(g->number[i])==c;
    return n;
}
static inline int on_ball(const Match *g){
    int c=g->group[g->turn];
    return snooker(g)?g->target:c<0?-1:remaining(g,c)?c:2;
}
static inline int legal(const Match *g,int n,int on){
    return n && (snooker(g)?(on==0?n>1:n==on):on<0?n!=8:in_group(n)==on);
}
static inline int available(const Match *g,int id){
    return id==0 || (arcade(g) && id>0 && id<=4 && !g->cool[g->turn][id] && g->energy[g->turn]>=price[id]);
}
static void rail(Segment *s,double x,double z,double u,double v){
    *s=(Segment){x,z,u-x,v-z,distance2(u-x,v-z)};
}
static void init_table(Table *t,int sn) {
    double w=t->w=sn?.889:.635,l=t->l=2*w;
    t->r=sn?.02625:.028575;
    t->baulk=sn?l-.737:l*.5;
    double gap=t->gap=sn?.066:.071,side=t->side=sn?.053:.059;
    int p=0,j=0;
    for(int a=-1;a<=1;a+=2){
        t->pockets[p++]=(Pocket){a*(w+.021),0,side*.95};
        for(int b=-1;b<=1;b+=2){
            t->pockets[p++]=(Pocket){a*(w+.006),b*(l+.006),gap*.845};
            rail(t->rails+j++,a*w,b*side,a*w,b*(l-gap));
            rail(t->rails+j++,0,b*l,a*(w-gap),b*l);
            rail(t->rails+j++,a*w,b*side,a*(w+.051),b*(side-.012));
            rail(t->rails+j++,a*w,b*(l-gap),a*(w+.053),b*(l-gap+.041));
            rail(t->rails+j++,a*(w-gap),b*l,a*(w-gap+.041),b*(l+.053));
        }
    }
}
static void still(Match *g,int i) {
    g->vx[i]=g->vz[i]=g->rx[i]=g->rz[i]=g->spin[i]=0.;
}
static void move_ball(Match *g,int i,double x,double z) {
    g->off[i]=0;
    g->pos.x[i]=x;g->pos.z[i]=z;
    still(g,i);
}
static void add_ball(Match *g,int n,double x,double z){
    int i=(int)g->count++;
    g->number[i]=n;
    g->spawn[i]=(Point2){x,z};
    move_ball(g,i,x,z);
}
static void init_match(Match *g,enum Mode mode,Kernel dispatch) {
    memset(g,0,sizeof *g);
    init_positions(&g->pos);
    g->pairs=dispatch.pairs;
    g->moving=dispatch.moving;
    g->mode=mode;
    int sn=snooker(g);
    init_table(&g->t,sn);
    const double r=g->t.r,l=g->t.l,b=g->t.baulk;
    g->win=g->group[0]=g->group[1]=-1;
    g->target=g->opening=1;
    g->uses[0]=g->uses[1]=g->energy[0]=g->energy[1]=3;
    g->hand=sn?IN_D:IN_PLAY;
    add_ball(g,0,sn?-.142:0,sn?b+.073:l*.5+.04);
    if(sn) {
        add_ball(g,2,.292,b);add_ball(g,3,-.292,b);add_ball(g,4,0,b);add_ball(g,5,0,0);
        add_ball(g,6,0,-l*.5);add_ball(g,7,0,-l+.324);
    }
    const int order[]={1,10,3,11,8,5,2,15,7,12,9,4,13,14,6};
    int k=0;
    for(int i=0;i<5;i++)for(int j=0;j<=i;j++)add_ball(g,sn?1:order[k++],
        (j-i*.5)*(2*r+.00014),-l*.5-(sn?2*r+.003:0)-i*(sqrt(3.)*r+.00012));
}
static int valid_point(const Match *g,double x,double z,unsigned skip,int hand){
    double r=g->t.r,dz=z-g->t.baulk;
    if(!isfinite(x)||!isfinite(z)||fabs(x)>g->t.w-r||fabs(z)>g->t.l-r)return 0;
    if(hand>=KITCHEN && (dz<0 || (hand==IN_D && distance2(x,dz)>.292*.292)))return 0;
    for(int j=0;j<6;j++){
        const Pocket *p=g->t.pockets+j;
        if(distance2(p->x-x,p->z-z)<square(p->r+.009))return 0;
    }
    for(unsigned j=0;j<g->count;j++)if(j!=skip&&!g->off[j] &&
        distance2(g->pos.x[j]-x,g->pos.z[j]-z)<square(2*r+.00015))return 0;
    return 1;
}
static int place_ball(Match *g,int i,double x,double z,int hand) {
    if(valid_point(g,x,z,i,hand)){move_ball(g,i,x,z);return 1;}
    if(snooker(g)&&g->number[i]>1){
        for(int n=7;n>=2;n--){
            Point2 q=g->spawn[n-1];
            if(valid_point(g,q.x,q.z,i,IN_PLAY)){move_ball(g,i,q.x,q.z);return 1;}
        }
    }
    for(double d=.003;d<4;d+=.008)for(double a=0.;a<6.284;a+=.012){
        double u=x+d*sin(a),v=z-d*cos(a);
        if(valid_point(g,u,v,i,hand)){move_ball(g,i,u,v);return 1;}
    }
    return 0;
}
static void arm(Match *g,int id){
    if(!arcade(g))return;
    int me=g->turn;
    for(int i=1;i<=4;i++)if(g->cool[me][i])g->cool[me][i]--;
    g->energy[me]-=price[id];
    g->cool[me][id]=recovery[id];
}
static int shoot(Match *g,Stroke s) {
    if(!available(g,s.skill)||!isfinite(s.a)||!(s.p>=.03&&s.p<=1.0)||
       !(s.elev>=0.&&s.elev<=ANGLE_LIMIT+1.e-8)||!(distance2(s.side,s.high)<=1.0000021)||g->win>=0)return 0;
    arm(g,s.skill);
    double x=sin(s.a),z=-cos(s.a),c=cos(s.elev),h=sin(s.elev);
    double offset=distance2(s.side,s.high);
    double speed=(.14+6.55*pow(s.p,1.34))*(.94+.06*c)*(1.-.18*offset);
    if(!g->turn){
        double grip=1.-.135*(1.-g->chalk)*offset;
        s.side*=grip;s.high*=grip;
        g->chalk*=.85;
        if(g->chalk<.01)g->chalk=0;
    }
    double v=speed*c,roll=(s.high*c*1.48-h*1.12)*speed,curve=-s.side*h*speed*1.74;
    g->vx[0]=x*v;g->vz[0]=z*v;
    g->rx[0]=x*roll-z*curve;g->rz[0]=z*roll+x*curve;
    g->spin[0]=s.side*speed*c*1.34;
    g->shot=(Shot){.on=on_ball(g),.skill=s.skill};
    g->hand=IN_PLAY;
    event(g,STRIKE,s.p*4,g->pos.x[0]);
    return 1;
}
static void activate(Match *g,unsigned j,double speed,double vx,double vz) {
    Shot *s=&g->shot;
    if(!s->skill || !legal(g,s->first,s->on))return;
    s->triggered=s->steps;
    s->centre=(Point2){g->pos.x[j],g->pos.z[j]};
    double k=fmin(speed,4.);
    switch(s->skill){
    case 1:
        for(unsigned i=1;i<g->count;i++){
            if(g->off[i]||i==j||g->number[i]==8)continue;
            double x=g->pos.x[i]-s->centre.x,z=g->pos.z[i]-s->centre.z,d=length2(x,z);
            if(d>=.34||d<1.e-7)continue;
            double gain=(.32+.34*k)*(1.-d/.34)/d;
            g->vx[i]+=gain*x;g->vz[i]+=gain*z;
        }
        break;
    case 2: still(g,0);break;
    case 4:{
        double d=length2(vx,vz);
        if(d<1.e-12)d=1.;
        g->vx[0]=g->rx[0]=-vx*(.24+.28*k)/d;
        g->vz[0]=g->rz[0]=-vz*(.24+.28*k)/d;
        g->spin[0]*=.18;
        break;
    }}
    event(g,POWER,s->skill,s->centre.x);
}
static void attract(Match *g){
    Shot *s=&g->shot;
    int i=s->hit;
    if(s->steps-s->triggered>648 || g->off[i])return;
    for(int j=0;j<6;j++){
        Pocket *p=g->t.pockets+j;
        double x=p->x-g->pos.x[i],z=p->z-g->pos.z[i],d2=distance2(x,z);
        if(d2>=.235*.235||d2<1.e-12)continue;
        double d=sqrt(d2),gain=5.8*(1.-d/.235)/(360.*d);
        g->vx[i]+=gain*x;g->vz[i]+=gain*z;
        g->rx[i]+=gain*x;g->rz[i]+=gain*z;
        return;
    }
}

static int at_bag(const Table *t,double x,double z){
    x=fabs(x);z=fabs(z);
    if(x>t->w+.045||z>t->l+.045)return 1;
    // Reflect into the positive quarter. No other pocket in either set
    // can be closer than its representative in the same quarter.
    const Pocket *side=t->pockets+3,*corner=t->pockets+5;
    return distance2(side->x-x,z)<side->r*side->r ||
           distance2(corner->x-x,corner->z-z)<corner->r*corner->r;
}
static inline void deflect(Match *g,unsigned i,const Segment *q){
    double *x=g->pos.x+i,*z=g->pos.z+i,r=g->t.r;
    Shot *s=&g->shot;
    double t=limit(((*x-q->x)*q->vx+(*z-q->z)*q->vz)/q->d2,0.,1.);
    double nx=*x-q->x-t*q->vx,nz=*z-q->z-t*q->vz,d=distance2(nx,nz);
    if(d>=r*r)return;
    d=d?sqrt(d):1.e-8;
    nx/=d;nz/=d;
    *x+=nx*(r-d);*z+=nz*(r-d);
    double vn=g->vx[i]*nx+g->vz[i]*nz;
    if(vn>=0.)return;
    double f=limit((g->spin[i]+g->vz[i]*nx-g->vx[i]*nz)*.22,vn*.25,-vn*.25);
    g->vx[i]-=1.78*vn*nx-f*nz;
    g->vz[i]-=1.78*vn*nz+f*nx;
    g->spin[i]-=2.5*f;
    g->rx[i]-=.48*vn*nx;
    g->rz[i]-=.48*vn*nz;
    if(s->first)s->rails|=1u<<i;
    event(g,CUSHION,-vn,*x);
}
static void edge_contact(Match *g,unsigned i,double v) {
    const Table *t=&g->t;
    double *x=g->pos.x+i,*z=g->pos.z+i;
    Shot *s=&g->shot;
    if(at_bag(&g->t,*x,*z)){
        g->off[i]=1;
        g->drop[i]=(Point2){*x,*z};
        s->pots[s->count++]=g->number[i];
        event(g,POCKET,v,*x);
        hidden_slot(&g->pos,i);
        return;
    }
    // Four ordered sets of five rails. Reject by a supporting line
    // before the segment projection. Read the centre again after each
    // deflection, including a ball touching two jaws or the middle seam.
    const double r=t->r+1.e-12,side=t->w-r,end=t->l-r;
    if(fabs(*x)<side && fabs(*z)<end)return;
    for(int k=0;k<4;k++){
        const Segment *q=t->rails+5*k;
        double a=k<2?-1.:1.,b=(k&1)?1.:-1.;
        if(a*(*x)<-r || b*(*z)<-r)continue;
        if(a*(*x)>=side)deflect(g,i,q);
        if(b*(*z)>=end)deflect(g,i,q+1);
        if(a*(*x)>=side){
            if(b*(*z)<=t->side+r)deflect(g,i,q+2);
            if(b*(*z)>=end-t->gap)deflect(g,i,q+3);
        }
        if(b*(*z)>=end && a*(*x)>=side-t->gap)deflect(g,i,q+4);
    }
}
static void contacts(Match *g,unsigned active) {
    Shot *s=&g->shot;
    double *px=g->pos.x,*pz=g->pos.z,dia=2*g->t.r;
    for(unsigned i=0;i<active;i++) {
        if(g->off[i])continue;
        for(unsigned j=i+1;j<g->count;j++){
            if(g->off[j])continue;
            double x=px[j]-px[i],z=pz[j]-pz[i],d=distance2(x,z);
            if(d>=dia*dia)continue;
            // Deterministic order matters in a tightly packed rack. Resolving
            // one pair can bring the next pair into range within this tick.
            if(d==0.){x=1.;z=0.;d=0.;}
            else {d=sqrt(d);x/=d;z/=d;}
            double h=(dia-d)*.5;
            px[j]+=h*x;pz[j]+=h*z;
            px[i]-=h*x;pz[i]-=h*z;
            double vx=g->vx[i],vz=g->vz[i];
            double vn=(vx-g->vx[j])*x+(vz-g->vz[j])*z;
            if(vn<=0.)continue;
            int first=i==0 && !s->first;
            if(first){s->first=g->number[j];s->hit=j;}
            double f=limit(((vz-g->vz[j])*x-(vx-g->vx[j])*z-g->spin[i]-g->spin[j])*.11,-.035*vn,.035*vn);
            double jx=.976*vn*x-f*z,jz=.976*vn*z+f*x;
            g->vx[j]+=jx;g->vz[j]+=jz;
            g->vx[i]-=jx;g->vz[i]-=jz;
            g->spin[i]+=2.5*f;g->spin[j]+=2.5*f;
            if(first&&s->skill)activate(g,j,vn,vx,vz);
            event(g,TAP,vn,px[i]);
        }
    }
}
static int tick(Match *g,int preview){
    unsigned active=preview?1:g->count;
    Shot *s=&g->shot;
    s->steps++;
    // A nonzero sweep is a certificate from the previous tick: every
    // stationary pair was separated and no collision response ran. Reset
    // after ANY overlap, even if it only nudged a centre without an impulse.
    unsigned run=preview?1u:s->sweep?s->sweep:(1u<<active)-1u;
    unsigned awake=0,moved=0,n=0;
    if(s->skill==3 && s->triggered){
        attract(g);
        if(!preview)run|=1u<<s->hit;
    }
    while(run){
        unsigned i=__builtin_ctz(run);
        run&=run-1;
        if(g->off[i])continue;
        double vx=g->vx[i],vz=g->vz[i],rx=g->rx[i],rz=g->rz[i],spin=g->spin[i];
        if(vx==0 && vz==0 && rx==0 && rz==0 && spin==0)continue;
        double v=length2(vx,vz),slip=length2(vx-rx,vz-rz);
        if(v+slip<.005){
            g->vx[i]=g->vz[i]=g->rx[i]=g->rz[i]=vx=vz=rx=rz=0.;
            if(!spin)continue;
        }
        awake|=1u<<i;
        if(slip>.0001){
            double k=fmin(1./3.5,(1.98*DT)/slip),jx=(rx-vx)*k,jz=(rz-vz)*k;
            g->vx[i]+=jx;g->vz[i]+=jz;
            g->rx[i]-=2.5*jx;g->rz[i]-=2.5*jz;
        }else if(v!=0.){
            double k=fmax(0.,1.-((snooker(g)?.145:.185)*DT)/v);
            g->rx[i]=g->vx[i]*=k;g->rz[i]=g->vz[i]*=k;
        }
        g->spin[i]=copysign(fmax(0.,fabs(spin)-DT*.73),spin);
        if(g->rotate)g->rotate(i,g->rx[i],g->rz[i],g->spin[i]);
        if(v==0 && slip==0)continue;
        moved|=1u<<i;
        n++;
        g->pos.x[i]+=g->vx[i]*DT;
        g->pos.z[i]+=g->vz[i]*DT;
        if(fabs(g->pos.x[i])>=g->t.w-g->t.gap || fabs(g->pos.z[i])>=g->t.l-g->t.gap)
            edge_contact(g,i,v);
    }
    double d2=4*g->t.r*g->t.r;
    int sparse=s->sweep && n<=3 && g->moving;
    if(preview || (sparse?g->moving(&g->pos,g->count,d2,moved):g->pairs(&g->pos,g->count,d2))){
        contacts(g,active);
        s->sweep=0;
    }else s->sweep=awake;
    return moved && s->steps<STEPS_LIMIT;
}
static int potted(const Shot *s,int n){
    for(int i=0;i<s->count;i++)if(s->pots[i]==n)return 1;
    return 0;
}
static void settle(Match *g) {
    for(unsigned i=0;i<g->count;i++)still(g,i);
    Shot *s=&g->shot;
    const int me=g->turn,other=1-me,first=s->first,on=s->on;
    int foul=potted(s,0)?SCRATCH:!first?MISS:!legal(g,first,on)?WRONG:SILENT;
    int keep=0,notice=SILENT;
    if(snooker(g)){
        int reds=0;
        for(unsigned i=1;i<g->count;i++)if(g->number[i]==1&&!g->off[i])reds++;
        int penalty=on>first?on:first;
        if(penalty<4)penalty=4;
        for(int i=0;i<s->count;i++){
            if(!foul&&(s->pots[i]!=first || (on!=1&&s->count>1)))foul=WRONG_POT;
            if(s->pots[i]>penalty)penalty=s->pots[i];
        }
        g->penalty=foul?penalty:0;
        if(foul){g->score[other]+=penalty;notice=foul;}
        else if(s->count){
            int points=first*s->count;
            g->score[me]+=points;g->streak+=points;
            keep=1;
        }
        for(unsigned i=1;i<g->count;i++)if(g->off[i] && g->number[i]>1 && potted(s,g->number[i]) && (on<2||foul))
            place_ball(g,(int)i,g->spawn[i].x,g->spawn[i].z,IN_PLAY);
        if(on<2)g->target=on==1&&keep?0:reds?1:2;
        else if(keep)g->target++;
        if(on==7&&(keep||foul)){
            if(g->score[0]==g->score[1]){
                place_ball(g,6,g->spawn[6].x,g->spawn[6].z,IN_PLAY);
                g->target=7;g->hand=IN_D;
                keep=0;notice=TIE_BLACK;
            }else g->win=g->score[1]>g->score[0];
        }
        if(g->off[0])g->hand=IN_D;
    }else{
        if(!foul&&!s->count&&(g->opening?__builtin_popcount(s->rails&~1u)<4:!s->rails))
            foul=g->opening?BREAK_FOUL:NO_RAIL;
        if(potted(s,8)){
            if(g->opening){
                for(unsigned i=1;i<g->count;i++)if(g->number[i]==8)place_ball(g,i,0,-g->t.l*.5,IN_PLAY);
                notice=RESPOT;
            }else g->win=!foul&&on==2?me:other;
        }
        if(foul){
            g->hand=g->opening?KITCHEN:ANYWHERE;
            notice=foul;
        }else{
            if(on==-1&&!g->opening&&s->count){
                g->group[me]=in_group(s->pots[0]);
                g->group[other]=1-g->group[me];
            }
            for(int j=0;j<s->count;j++)if(legal(g,s->pots[j],on))keep=1;
        }
        if(g->group[0]>=0)for(int i=0;i<2;i++)g->score[i]=7-remaining(g,g->group[i]);
        if(g->win>=0)g->score[g->win]=8;
    }
    if(g->hand)place_ball(g,0,g->spawn[0].x,g->spawn[0].z,g->hand);
    if(!keep){g->turn=other;g->streak=0;}
    if(arcade(g)&&!foul&&g->energy[me]<5)g->energy[me]++;
    g->opening=0;
    g->notice=notice;g->foul=foul;g->keep=keep;
}
#endif
