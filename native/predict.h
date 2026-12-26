#ifndef EMBER_PREDICT_H
#define EMBER_PREDICT_H
typedef struct {float x,z,u,v,h,w,opacity,tint;} Strip;
#define TRACE_CAPACITY (MAX_BALLS*(STEPS_LIMIT/6+1))
typedef struct {Strip *p;unsigned n;} Lines;
static void segment(Lines *a,double x,double z,double u,double v,double h,double w,double alpha,int tint){
    if(w>0. && fabs(x-u)+fabs(z-v)<1.e-8)return;
    a->p[a->n++]=(Strip){x,z,u,v,h,w,alpha,tint};
}
static void future(Match *g,Stroke stroke,Lines *lines){
    Point2 last[MAX_BALLS];
    for(unsigned j=0;j<g->count;j++)last[j]=(Point2){g->pos.x[j],g->pos.z[j]};
    lines->n=0;
    if(!shoot(g,stroke))return;
    for(int step=0;;step++){
        int more=tick(g,0);
        if(more && step%6)continue;
        for(unsigned j=0;j<g->count;j++){
            Point2 p=g->off[j]?g->drop[j]:(Point2){g->pos.x[j],g->pos.z[j]};
            if(g->off[j] && !last[j].x && !last[j].z)continue;
            if(fabs(last[j].x)<4.)segment(lines,last[j].x,last[j].z,p.x,p.z,g->t.r,.0017,.8,j==0?0:j==(unsigned)g->shot.hit?1:2);
            last[j]=p;
        }
        if(!more)break;
    }
}
// A single producer and a single worker. Signal ownership of the job
// with events. While the worker owns the data, only the last published
// forecast may be used by the render thread.
static struct {
    HANDLE thread,wake,done;
    LONG quit;
    unsigned token,sent,busy,bot;
    Match game;
    Stroke stroke;
    uint32_t rng;
    Plan plan;
    Strip a[TRACE_CAPACITY],b[TRACE_CAPACITY];
    Lines output,published;
} sim;
static DWORD WINAPI compute_prediction(LPVOID p){
    (void)p;
    for(;;){
        WaitForSingleObject(sim.wake,INFINITE);
        if(InterlockedCompareExchange(&sim.quit,0,0))break;
        if(sim.bot)sim.plan=plan_shot(&sim.game,&sim.rng);
        else future(&sim.game,sim.stroke,&sim.output);
        SetEvent(sim.done);
    }
    return 0;
}
static void predictions_init(void){
    sim.output.p=sim.a;sim.published.p=sim.b;
    sim.wake=CreateEventW(NULL,FALSE,FALSE,NULL);
    sim.done=CreateEventW(NULL,FALSE,FALSE,NULL);
    if(!sim.wake||!sim.done || !(sim.thread=CreateThread(NULL,0,compute_prediction,NULL,0,NULL)))
        fatal("Simulation worker initialization");
}
static void predictions_stop(void){
    InterlockedExchange(&sim.quit,1);
    SetEvent(sim.wake);
    WaitForSingleObject(sim.thread,INFINITE);
    CloseHandle(sim.thread);CloseHandle(sim.wake);CloseHandle(sim.done);
}
static void discard_prediction(void){
    sim.token++;sim.published.n=0;play.preview_dirty=1;
}
static void predictions_poll(void){
    if(sim.busy && WaitForSingleObject(sim.done,0)==WAIT_OBJECT_0){
        sim.busy=0;
        if(sim.sent==sim.token){
            if(sim.bot && play.phase==THINKING){
                play.stick=sim.plan.stroke;
                if(play.game.hand)move_ball(&play.game,0,sim.plan.cue.x,sim.plan.cue.z);
                play.pull=.017;
                play.waiting=0;
            }else if(!sim.bot && play.paths && play.phase==AIMING){
                Lines swap=sim.output;
                sim.output=sim.published;
                sim.published=swap;
            }
        }
    }
    int bot=play.phase==THINKING && play.waiting;
    if(sim.busy || !(bot || (play.phase==AIMING && play.paths && play.preview_dirty)))return;
    sim.game=play.game;
    sim.game.rotate=NULL;sim.game.event=NULL;
    sim.bot=bot;
    sim.sent=sim.token;
    sim.stroke=play.stick;
    sim.busy=1;
    if(bot)sim.rng=random32(&seed);
    play.preview_dirty=0;
    SetEvent(sim.wake);
}
static void finish_turn(void){
    Match *g=&play.game;
    settle(g);
    discard_prediction();
    if(g->notice)tip_message(notices[g->notice]);
    if(g->win>=0)phase(FINISHED);
    else if(g->turn){
        play.waiting=1;
        phase(THINKING);
    }else if(g->hand)phase(PLACING);
    else start_aim();
}
static void next_state(double dt){
    if(panel||play.phase==FINISHED)return;
    play.time+=dt;play.age+=dt;
    if(play.phase==AIMING){
        if(play.charge){
            play.stick.p=fmin(1.,.03+(play.time-play.charge_at)*.85);
            play.preview_dirty=1;
        }
        play.pull=.017+(play.charge?.2*play.stick.p:0.);
    }else if(play.phase==THINKING){
        if(!play.waiting && play.age>1.35)shoot_now();
    }else if(play.phase==STROKING){
        double k=play.age/.265;
        play.pull=(.04+.17*play.stick.p)*fmin(1.,limit(1.-(k-.66)/.34,0.,.17+1.63*k));
        if(k>=1.){
            if(!shoot(&play.game,play.stick))fatal("Invalid stroke");
            save_pose();
            play.accum=play.age-.265;
            phase(ROLLING);
            dt=0.;
        }
    }
    if(play.phase==ROLLING){
        play.accum+=dt;
        while(play.accum>=DT){
            play.accum-=DT;
            save_pose();
            if(!tick(&play.game,0)){
                finish_turn();break;
            }
        }
    }
    predictions_poll();
}
#endif
