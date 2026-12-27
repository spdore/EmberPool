#ifndef EMBER_PLAY_H
#define EMBER_PLAY_H
#include "aim.h"
enum Stage {MENU,PLACING,AIMING,STROKING,ROLLING,THINKING,FINISHED};
enum Watch {PULL_BACK,HOLD,ACROSS};
typedef struct {V3 p;double yaw,pitch,dist,span,shift;} Pose;
typedef struct {double q[4],drop;float dye[4];} BallVisual;
typedef struct {
    enum Stage phase;
    Match game;
    Stroke stick;
    BallVisual spin[MAX_BALLS];
    double prev[MAX_BALLS][6];
    double age,time,accum,charge_at,pull,orbit,pitch,zoom;
    double low_zoom,low_pitch,low_orbit,watch_yaw,watch_pitch,overview;
    double map_x,map_z,map_zoom,fade_at,last_chalk,arrow_age,anchor_yaw;
    int top,snap,fine,low,charge,waiting,have_pose,hold,paths,anchor,preview_dirty;
    Pose pose,shot_pose;
    float model[16];
    int draw_cue;
    const wchar_t *banner;
} Session;
static Session play;
static struct {
    int view,guide,stable,sfx,music,muted,track,shuffle,fullscreen;
} settings={HOLD,1,1,70,36,0,0,0,1};
static int panel=0,show_fps=0;
static double fps;
static uint32_t seed=34028;
static const wchar_t *moves[]={L"普通击球",L"裂阵",L"定星",L"引潮",L"回锋"};
static const wchar_t *notices[]={
    L"",L"母球落袋",L"未碰球",L"错球",L"错球入袋",L"开球不足四库",L"未碰库",L"黑八复位",L"决胜黑球"
};
static void sound_event(int,double,double);
static void tip_message(const wchar_t *message){
    play.banner=message;play.fade_at=play.time+1.9;
}
static void phase(enum Stage stage){
    play.phase=stage;
    play.age=0.;
    play.charge=0;
    if(stage==PLACING){
        play.map_x=play.map_z=0.;
        play.map_zoom=1.;
    }
}
static void rotate_quat(double *q,double x,double y,double z,double theta) {
    double len=sqrt(x*x+y*y+z*z);
    if(!len)return;
    double k=sin(theta*len*.5)/len,w=cos(theta*len*.5);
    x*=k;y*=k;z*=k;
    const double a=q[0],b=q[1],c=q[2],d=q[3];
    q[0]=w*a+x*d+y*c-z*b;
    q[1]=w*b+y*d+z*a-x*c;
    q[2]=w*c+z*d+x*b-y*a;
    q[3]=w*d-x*a-y*b-z*c;
}
static void rotate_visual(int id,double rx,double rz,double spin){
    rotate_quat(play.spin[id].q,rz,spin,-rx,DT/play.game.t.r);
}
static void linear_rgb(float *p,unsigned color) {
    for(int i=0;i<3;i++){
        double c=((color>>(16-8*i))&255)/255.;
        p[i]=(float)(c<.04045?c/12.92:pow((c+.055)/1.055,2.4));
    }
}
static void reset_lens(void) {
    play.orbit=play.watch_yaw=play.map_x=play.map_z=0.;
    play.pitch=.378;play.zoom=1.22;play.map_zoom=play.overview=1.;
    play.watch_pitch=1.08;play.low=play.hold=0;
    play.anchor_yaw=play.stick.a;
    play.snap=1;
}
static void low_camera(void) {
    if(play.phase!=AIMING)return;
    play.top=0;
    if(play.low){
        play.zoom=play.low_zoom;play.pitch=play.low_pitch;play.orbit=play.low_orbit;
        play.low=0;
    }else{
        play.low_zoom=play.zoom;play.low_pitch=play.pitch;play.low_orbit=play.orbit;
        play.low=1;play.zoom=.72;play.pitch=.105;play.orbit=0;
    }
    play.anchor_yaw=play.stick.a;
}
static void start_aim(void) {
    Match *g=&play.game;
    Option o[N_OPTIONS];
    double a=options(g,o)?o[0].a:0.;
    Hit h=trace(g,a);
    if(!g->opening&&h.id){
        double direct=direction(g->pos.x[h.id]-g->pos.x[0],g->pos.z[h.id]-g->pos.z[0]);
        if(trace(g,direct).id==h.id)a=direct;
    }
    play.stick=(Stroke){.a=a,.p=g->opening?(snooker(g)?.47:.94):.44};
    play.pull=.017;
    play.orbit=0.;
    play.anchor_yaw=a;
    play.preview_dirty=1;
    play.waiting=0;
    phase(AIMING);
}
static void new_match(int which) {
    memset(&play,0,sizeof play);
    panel=0;
    Match *g=&play.game;
    init_match(g,which<0?CLASSIC:(enum Mode)which,kernel);
    g->rotate=rotate_visual;
    g->event=sound_event;
    static const unsigned pool[]={0xfff4d8,0xffb603,0x184bbc,0xcb1115,0x602393,0xf7640b,0x085037,0x80152a,0x100f13};
    static const unsigned color[]={0xfff9e9,0xce0911,0xffcf06,0x098440,0x82431e,0x116bcc,0xff839e,0x09090b};
    for(unsigned i=0;i<g->count;i++){
        BallVisual *v=play.spin+i;
        v->q[3]=1.;
        rotate_quat(v->q,0,0,1,(i%5)*.29-.6);
        rotate_quat(v->q,0,1,0,fmod(i*2.4,1.54)-.74);
        rotate_quat(v->q,1,0,0,-.72+(i%4)*.11);
        int n=g->number[i];
        linear_rgb(v->dye,snooker(g)?color[n]:pool[n>8?n-8:n]);
        v->dye[3]=snooker(g)?0:(float)n;
    }
    linear_rgb(gpu_data+36,snooker(g)?0x217149:0x0e605b);
    deck=geometry.table+snooker(g);
    reset_lens();
    play.last_chalk=-20.;
    play.anchor=settings.stable;
    if(which<0)phase(MENU);
    else if(g->hand)phase(PLACING);
    else start_aim();
}
static void save_pose(void){
    Match *g=&play.game;
    for(unsigned i=0;i<g->count;i++){
        double *p=play.prev[i];
        p[0]=g->pos.x[i];p[1]=g->pos.z[i];
        memcpy(p+2,play.spin[i].q,4*sizeof(double));
    }
}
static void play_ball_data(double dt) {
    Match *g=&play.game;
    const Table *t=&g->t;
    Neighbours near_set={0};
    // Any shaded surface point is at most one radius from its centre.
    // Distances above sqrt(30) radii make zero contribution in the shader.
    // The xz projection only enlarges that set. 6.5 leaves rounding margin.
    near_set.limit2=(float)square(6.5*t->r);
    put4(gpu_data+20,t->w,t->l,t->r,t->baulk);
    put4(gpu_data+32,(float)g->count,(float)snooker(g),0,0);
    for(unsigned i=0;i<g->count;i++){
        BallVisual *v=play.spin+i;
        double d=v->drop=g->off[i]?fmin(1.,v->drop+dt*5.):0.;
        float *p=gpu_data+40+4*i;
        // Present one fixed step behind simulation. Interpolate the sphere
        // orientation as well as its centre. Normalize once per ball.
        const double *a=play.prev[i];
        double u=(play.phase==ROLLING && !g->off[i])?1.-play.accum/DT:0.;
        double x=g->off[i]?g->drop[i].x:g->pos.x[i],z=g->off[i]?g->drop[i].z:g->pos.z[i];
        put4(p,x+(a[0]-x)*u,t->r-.067*d*d,z+(a[1]-z)*u,t->r*(1.-d*d*d));
        near_set.x[i]=p[0];near_set.z[i]=p[2];
        if(p[3]>=.001f)near_set.live|=1u<<i;
        memcpy(p+88,v->dye,sizeof v->dye);
        double q[4],d2=0.;
        for(int j=0;j<4;j++){q[j]=v->q[j]+u*(a[j+2]-v->q[j]);d2+=q[j]*q[j];}
        double inv=1./sqrt(d2);
        for(int j=0;j<4;j++)p[176+j]=(float)(q[j]*inv);
    }
    kernel.nearby(&near_set,g->count);
    for(unsigned i=0;i<g->count;i++){
        float *payload=gpu_data+40+88+3+4*i;
        // 22 neighbours + 4 bits of ball number. Keep the float normal
        // even when the mask is empty; the shader decodes its raw bits.
        uint32_t bits=0x3c000000u|((uint32_t)*payload<<22)|(near_set.nearby[i]&~(1u<<i));
        memcpy(payload,&bits,sizeof bits);
    }
}
static void choose_skill(int id){
    if(play.phase!=AIMING || !arcade(&play.game) || play.charge || id<1 || id>4)return;
    if(!available(&play.game,id)){
        tip_message(play.game.cool[0][id]?L"绝技仍在冷却":L"能量不足");
        return;
    }
    play.stick.skill=play.stick.skill==id?0:id;
    play.preview_dirty=1;
}
static void chalk_cue(void) {
    Match *g=&play.game;
    if(play.phase!=AIMING || play.charge || play.time-play.last_chalk<1.2)return;
    if(!g->uses[0] || g->chalk>=1.){
        tip_message(!g->uses[0]?L"巧粉已经用完":L"巧粉已满");return;
    }
    --g->uses[0];g->chalk=1.;
    play.last_chalk=play.time;play.preview_dirty=1;
    sound_event(CHALK,1.,0.);
}
static void shot_lens(void){
    play.hold=!play.game.turn && settings.view==HOLD;
    play.watch_yaw=settings.view==ACROSS?-PI*.5:play.stick.a+play.orbit;
    play.watch_pitch=1.08;
    play.overview=1.;
}
static void shoot_now(void) {
    if(panel || !(play.phase==AIMING || (play.phase==THINKING&&!play.waiting)))return;
    if(!available(&play.game,play.stick.skill))return;
    if(!play.game.turn){
        play.shot_pose=play.pose;
        shot_lens();
    }else play.hold=0;
    phase(STROKING);
}
static void aim_delta(double change) {
    play.stick.a+=change;
    play.preview_dirty=1;
}
static void aim_at(double a) {
    if(cos(a-play.stick.a-play.orbit)<.48)play.snap=1;
    play.stick.a=play.anchor_yaw=a;
    play.orbit=0.;
    play.preview_dirty=1;
}
static void tip_offset(double x,double y){
    double k=fmax(1.,length2(x,y));
    play.stick.side=x/k;play.stick.high=y/k;
    play.preview_dirty=1;
}
#endif
