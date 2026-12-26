#ifndef EMBER_CAMERA_H
#define EMBER_CAMERA_H
// Match the independent wheel ranges and projection in app/engine/camera.mjs.
static const double near_zoom=.275,far_zoom=1.48,max_aim_span=.56;
static const double min_overview=.92;
static inline int overhead(void){return play.top||play.phase==PLACING;}
static inline double aspect(void){return (double)screen_w/screen_h;}
static inline double map_span(void){
    const Table *t=&play.game.t;
    return fmax((t->l+.18)/(.88*aspect()),(t->w+.15)/.714)/play.map_zoom;
}
static Point2 map_location(double x,double y) {
    double scale=map_span();
    return (Point2){play.map_x+(2.*y/screen_h-1.)*scale,play.map_z+(1.-2.*x/screen_w)*scale*aspect()};
}
static void limit_map(void) {
    double factor=limit((1.-1./play.map_zoom)*1.12,0.,1.);
    double w=play.game.t.w*factor,l=play.game.t.l*factor;
    play.map_x=limit(play.map_x,-w,w);play.map_z=limit(play.map_z,-l,l);
}
static void zoom_at(double x,double y,double clicks) {
    double factor=exp(limit(.1632*clicks,-1.224,1.224));
    if(overhead()){
        Point2 a=map_location(x,y);
        play.map_zoom=limit(play.map_zoom*factor,.84,6.);
        Point2 b=map_location(x,y);
        play.map_x+=a.x-b.x;play.map_z+=a.z-b.z;
        limit_map();
    }else if(play.phase==AIMING || (play.phase==STROKING && !play.game.turn)) {
        play.zoom=limit(play.zoom/factor,near_zoom,far_zoom);
        play.low=0;
    }else play.overview=limit(play.overview*factor,min_overview,3.2);
}
static double gap_to_edge(double x,double z,double dx,double dz,const Table *t) {
    return fmin((t->w-copysign(1.,dx)*x)/fmax(.00000001,fabs(dx)),(t->l-copysign(1.,dz)*z)/fmax(.00000001,fabs(dz)));
}
static double clearance_pitch(const Match *g,double yaw,double pitch) {
    double a=sin(yaw),b=cos(yaw),r=g->t.r,x=g->pos.x[0],z=g->pos.z[0];
    double edge=fmax(r,gap_to_edge(x,z,-a,b,&g->t)),h=.058-r;
    double result=fmax(pitch,fmin(1.39,atan2(h,edge)+asin(.74*r/length2(h,edge))));
    for(unsigned i=1;i<g->count;i++){
        if(g->off[i])continue;
        double dx=g->pos.x[i]-x,dz=g->pos.z[i]-z,d=dz*b-dx*a;
        if(d<=0.)continue;
        double side=(dx*b+dz*a)/(2*r);
        if(fabs(side)>=1.)continue;
        result=fmax(result,asin(fmin(.965,1.96*r*sqrt(1.-side*side)/d)));
    }
    return result;
}
static double eye_limit(V3 p,double a,double pitch,double overview) {
    double dx=-sin(a),dz=cos(a),h=cos(pitch);
    double height=2.68+1.97*ease((pitch-.63)/.49);
    double dist=(height-p.y)/fmax(.001,sin(pitch));
    double side=3.08+.57*overview;
    if(fabs(dx)>.0001)dist=fmin(dist,((dx>0?side:-side)-p.x)/(h*dx));
    if(fabs(dz)>.0001)dist=fmin(dist,((dz>0?4.27:-2.63-.67*overview)-p.z)/(h*dz));
    return dist;
}
static Pose player_pose(void){
    Match *g=&play.game;
    double x=g->pos.x[0],z=g->pos.z[0],r=g->t.r;
    // A locked aiming camera keeps the cloth still during fine adjustments.
    // Beyond the field of view re-centre on the new line of play.
    if(play.anchor && fabs(remainder(play.stick.a-play.anchor_yaw,TAU))>.265)play.anchor_yaw=play.stick.a;
    double yaw=(play.anchor?play.anchor_yaw:play.stick.a)+play.orbit;
    double pitch=clearance_pitch(g,yaw,play.pitch);
    double len=gap_to_edge(x,z,sin(yaw),-cos(yaw),&g->t);
    double lift=ease((pitch-.52)/.72),shift=-.37-.018*lift,scale=.389+.098*lift;
    double fit=len*(sin(pitch)/((.68-shift)*scale)-cos(pitch));
    V3 p=v3(x,r,z);
    double room=eye_limit(p,yaw,pitch,0.);
    double closest=fmax(1.22*g->t.l,fit)*near_zoom/1.22;
    double furthest=fmin(fmax(g->t.l*far_zoom,fit),room*max_aim_span/scale);
    double t=limit((play.zoom-near_zoom)/(far_zoom-near_zoom),0.,1.);
    double ideal=closest+(furthest-closest)*t;
    double d=limit(ideal,.34,room);
    return (Pose){p,yaw,pitch,d,scale*ideal/d,shift};
}
static Pose watch_pose(void){
    const Table *t=&play.game.t;
    double yaw=play.watch_yaw,pitch=play.watch_pitch,dist=fmin(2.86*t->l,eye_limit(v3(0,0,0),yaw,pitch,1.));
    double ca=cos(yaw),sa=sin(yaw),cp=cos(pitch),sp=sin(pitch),span=.16;
    double bottom=INFINITY,top=-INFINITY;
    for(int i=-1;i<=1;i+=2)for(int j=-1;j<=1;j+=2){
        double x=i*(t->w+.16),z=j*(t->l+.16);
        double depth=dist+cp*(sa*x-ca*z)-.054*sp;
        double up=sp*(sa*x-ca*z)+.054*cp;
        span=fmax(span,fabs(ca*x+sa*z)/(.9*aspect()*depth));
        bottom=fmin(bottom,up/depth);
        top=fmax(top,up/depth);
    }
    span=fmax(span,(top-bottom)/1.61);
    double shift=-.055-(top+bottom)*.5/span;
    return (Pose){v3(0,0,0),yaw,pitch,dist,span/fmax(min_overview,play.overview),shift};
}
static double follow(double a,double b,double k){
    // A difference below a small fraction of a pixel must not keep a
    // completed camera transition alive for hundreds of redundant frames.
    return fabs(a-b)<.000001?b:a+(b-a)*k;
}
static void camera(double dt) {
    Match *g=&play.game;
    if(play.phase==MENU){
        double x=-.252-.064*sin(play.time*.12);
        projection(v3(x,.166,-.082),v3(-.175-x,-.14,-.684),v3(0,1,0),tan(17*PI/180),aspect(),0,0.);
        play.have_pose=0;return;
    }
    if(overhead()){
        projection(v3(play.map_x,2.65,play.map_z),v3(0,-1,0),v3(-1,0,0),map_span(),aspect(),1,0);
        play.have_pose=play.snap=0;return;
    }
    int watch=g->turn||play.phase==FINISHED||play.phase==ROLLING||play.phase==THINKING;
    Pose goal;
    if(play.phase==ROLLING && !g->turn && play.hold && play.shot_pose.dist>0.){
        goal=play.shot_pose;
        goal.span=fmin(max_aim_span,goal.span/fmax(min_overview,play.overview));
    }else goal=watch?watch_pose():player_pose();
    if(play.phase==STROKING&&!g->turn)play.shot_pose=goal;
    Pose *a=&play.pose;
    if(play.snap||!play.have_pose)*a=goal;
    else{
        double k=1.-exp(-dt*(watch?7.8:22.));
        double diff=remainder(goal.yaw-a->yaw,TAU);
        a->yaw=fabs(diff)<.000001?goal.yaw:a->yaw+k*diff;
        a->p.x=follow(a->p.x,goal.p.x,k);
        a->p.y=follow(a->p.y,goal.p.y,k);
        a->p.z=follow(a->p.z,goal.p.z,k);
        a->pitch=follow(a->pitch,goal.pitch,k);
        a->dist=follow(a->dist,goal.dist,k);
        a->span=follow(a->span,goal.span,k);
        a->shift=follow(a->shift,goal.shift,k);
        if(!watch)a->pitch=fmax(a->pitch,clearance_pitch(g,a->yaw,play.pitch)-.002);
    }
    play.snap=0;play.have_pose=1;
    V3 dir=v3(sin(a->yaw)*cos(a->pitch),-sin(a->pitch),-cos(a->yaw)*cos(a->pitch));
    double d=fmin(a->dist,eye_limit(a->p,a->yaw,a->pitch,limit(1.-a->p.y/g->t.r,0.,1.)));
    double span=fmin(a->span*a->dist/d,fmax(max_aim_span,a->span));
    projection(sub3(a->p,mul3(dir,d)),dir,v3(0,1,0),span,aspect(),0,a->shift);
}
static int point_aim(double x,double y,int snap,double *out){
    Match *g=&play.game;
    double dx=(2*x/screen_w-1.)/lens.sx,dy=(1.-2*y/screen_h-lens.shift)/lens.sy;
    V3 u=add3(mul3(lens.right,dx),mul3(lens.up,dy));
    V3 origin=lens.ortho?add3(lens.eye,u):lens.eye;
    V3 dir=lens.ortho?lens.forward:unit3(add3(lens.forward,u));
    double nearest=1.e9,r=g->t.r;
    int id=-1;
    if(snap)for(unsigned i=0;i<g->count;i++){
        if(g->off[i])continue;
        V3 v=sub3(v3(g->pos.x[i],r,g->pos.z[i]),origin);
        double a=dot3(v,dir),d=r*r-(dot3(v,v)-a*a);
        if(a<.012||d<0.)continue;
        double t=a-sqrt(d);
        if(t<nearest){nearest=t;id=(int)i;}
    }
    if(id==0)return 0;
    if(id>0){*out=direction(g->pos.x[id]-g->pos.x[0],g->pos.z[id]-g->pos.z[0]);return 1;}
    if(dir.y>=-1.e-10)return 0;
    V3 p=add3(origin,mul3(dir,((snap?0.:r)-origin.y)/dir.y));
    if(snap&&(fabs(p.x)>g->t.w||fabs(p.z)>g->t.l)){
        int found=0;
        for(int j=0;j<6;j++){
            Pocket b=g->t.pockets[j];
            if(distance2(p.x-b.x,p.z-b.z)<b.r*b.r){p.x=b.x;p.z=b.z;found=1;break;}
        }
        if(!found)return 0;
    }
    if(distance2(p.x-g->pos.x[0],p.z-g->pos.z[0])<square(snap?r:.001))return 0;
    *out=direction(p.x-g->pos.x[0],p.z-g->pos.z[0]);
    return 1;
}
#endif
