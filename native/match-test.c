#include "aim.h"
#include <stdio.h>
#include <stdlib.h>
#include <assert.h>
#include <time.h>
static void check_rails(void){
    uint32_t rng=72431;
    for(int mode=0;mode<2;mode++){
        Match g,ref;
        init_match(&g,mode?SNOOKER:CLASSIC,select_kernel(0));
        const Table *t=&g.t;
        g.shot.first=2;
        for(int k=0;k<160000;k++){
            const Segment *q=t->rails+(k%20);
            double p=(k%19==0)?0.:(k%23==0)?1.:uniform01(&rng);
            double x=q->x+p*q->vx,z=q->z+p*q->vz;
            if(k%17==0)x=0.;
            if(k%13==0)z=0.;
            if(k%29==0)x=nextafter(copysign(t->w-t->r,x),0.);
            else x+=.28*(uniform01(&rng)-.5);
            if(k%31==0)z=copysign(t->l-t->r,z);
            else z+=.28*(uniform01(&rng)-.5);
            int bag=fabs(x)>t->w+.045||fabs(z)>t->l+.045;
            for(int j=0;j<6;j++){
                const Pocket *h=t->pockets+j;
                bag|=distance2(h->x-x,h->z-z)<h->r*h->r;
            }
            assert(at_bag(t,x,z)==bag);
            int near_edge=fabs(x)>=t->w-t->gap || fabs(z)>=t->l-t->gap;
            if(bag){assert(near_edge);continue;}
            move_ball(&g,0,x,z);
            g.vx[0]=uniform01(&rng)*12.-6.;
            g.vz[0]=uniform01(&rng)*12.-6.;
            g.spin[0]=uniform01(&rng)*8.-4.;
            g.shot.rails=0;
            memcpy(&ref,&g,sizeof ref);
            if(near_edge)edge_contact(&g,0,1.);
            for(int j=0;j<20;j++)deflect(&ref,0,t->rails+j);
            assert(!memcmp(&ref,&g,sizeof ref));
        }
    }
    puts("320000 pocket and cushion cases matched the complete rail scan");
}
static void check_games(Kernel k,unsigned rounds) {
    int max_shots=0,steps=0,skills[5]={0};
    uint32_t seed=91;
    clock_t start=clock();
    for(int m=0;m<3;m++) for(unsigned r=0;r<rounds;r++){
        Match g;
        init_match(&g,m,k);
        int strokes=0;
        while(g.win<0&&strokes++<180){
            Plan plan=plan_shot(&g,&seed);
            skills[plan.stroke.skill]++;
            if(g.hand){
                assert(valid_point(&g,plan.cue.x,plan.cue.z,0,g.hand));
                move_ball(&g,0,plan.cue.x,plan.cue.z);
            }
            assert(shoot(&g,plan.stroke));
            Match ref=g;
            ref.pairs=pairs_ref;
            int more;
            do{
                more=tick(&g,0);
                ref.shot.sweep=0; // independently integrate and check every pair
                assert(tick(&ref,0)==more);
                assert(memcmp(&g.pos,&ref.pos,sizeof(Positions))==0);
                assert(!memcmp(g.vx,ref.vx,sizeof g.vx) && !memcmp(g.vz,ref.vz,sizeof g.vz));
                assert(!memcmp(g.rx,ref.rx,sizeof g.rx) && !memcmp(g.rz,ref.rz,sizeof g.rz));
                assert(!memcmp(g.spin,ref.spin,sizeof g.spin) && !memcmp(g.off,ref.off,sizeof g.off));
            }while(more);
            steps+=g.shot.steps;
            assert(g.shot.steps<STEPS_LIMIT);
            settle(&g);
            for(int i=0;i<2;i++)assert(g.energy[i]>=0&&g.energy[i]<=5);
            for(unsigned i=0;i<g.count;i++)if(!g.off[i]){
                assert(isfinite(g.pos.x[i])&&isfinite(g.pos.z[i]));
                assert(fabs(g.pos.x[i])<=g.t.w+.05&&fabs(g.pos.z[i])<=g.t.l+.05);
            }
        }
        if(g.win<0)printf("Unfinished mode %d seed %u %d:%d\n",m,seed,g.score[0],g.score[1]);
        assert(g.win>=0);
        if(strokes>max_shots)max_shots=strokes;
    }
    printf("%s %u matches, %d steps identical to scalar, longest %d strokes, cards %d %d %d %d, %.2f s\n",k.name,
        3*rounds,steps,max_shots,skills[1],skills[2],skills[3],skills[4],(clock()-start)/(double)CLOCKS_PER_SEC);
}
static void fixture(int m,int id,int case_id){
    Match g;
    init_match(&g,m,select_kernel(2));
    if(case_id){
        assert(g.count<=MAX_BALLS);
        for(unsigned i=3;i<MAX_BALLS && i<g.count;i++){g.off[i]=1;hidden_slot(&g.pos,i);}
        move_ball(&g,0,0,.5);move_ball(&g,1,0,0);move_ball(&g,2,.12,0);
        g.opening=0;
    }
    Stroke a={.a=case_id?0.:m==SNOOKER?.023:0.,.p=case_id?.5:.87,.skill=id};
    assert(shoot(&g,a));
    while(tick(&g,0)){}
    printf("%d %d %d %d %d %d %d",m,id,case_id,g.shot.steps,g.shot.first,g.shot.count,g.shot.triggered);
    settle(&g);
    printf(" %d %d %d",g.turn,g.score[0],g.score[1]);
    for(unsigned i=0;i<g.count;i++)printf(" %.12g %.12g",g.off[i]?0.:g.pos.x[i],g.off[i]?0.:g.pos.z[i]);
    puts("");
}
int main(int argc,char **argv){
    if(argc>1&&!strcmp(argv[1],"fixtures")){
        for(int m=0;m<3;m++)for(int id=0;id<=(m==ARCADE?4:0);id++)for(int s=0;s<=1;s++)fixture(m,id,s);
        return 0;
    }
    unsigned rounds=argc>1?atoi(argv[1]):3;
    check_rails();
    for(int i=1;i<=2;i++)check_games(select_kernel(i),rounds);
    return 0;
}
