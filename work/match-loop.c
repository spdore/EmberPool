// Shared harness for comparing the checked-out game with an older revision.
// No screen or audio. Keep draw choices, skills and the RNG sequence observable.
#ifdef NDEBUG
#error Match validation requires assertions
#endif
#include "aim.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
static uint64_t signature=0;
static void absorb(const void *block,size_t size){
    const unsigned char *p=block;
    for(size_t i=0;i<size;i++)signature=(signature^p[i])*UINT64_C(1099511628211);
}
int main(int argc,char **argv){
    unsigned rounds=argc>1?atoi(argv[1]):4;
    Kernel k=select_kernel(argc>2?atoi(argv[2]):2);
    uint32_t seed=91;
    int games=0,strokes=0,steps=0;
    for(int m=0;m<3;m++)for(unsigned i=0;i<rounds;i++){
        Match g;
#ifdef EMBER_LEGACY
        init_match(&g,m,k.pairs);
#else
        init_match(&g,m,k);
#endif
        int shots=0;
        while(g.win<0){
            Plan plan=plan_shot(&g,&seed);
            assert(++shots<=180);
            if(g.hand){
                assert(valid_point(&g,plan.cue.x,plan.cue.z,0,g.hand));
                move_ball(&g,0,plan.cue.x,plan.cue.z);
            }
            assert(shoot(&g,plan.stroke));
            while(tick(&g,0)){}
            assert(g.shot.steps<STEPS_LIMIT);
            steps+=g.shot.steps;
            absorb(&g.shot.skill,sizeof g.shot.skill);
            absorb(&g.shot.steps,sizeof g.shot.steps);
            absorb(&g.pos,sizeof g.pos);
            settle(&g);
            absorb(&g.score,sizeof g.score);
            absorb(&g.turn,sizeof g.turn);
            absorb(&g.win,sizeof g.win);
            ++strokes;
        }
        ++games;
    }
    printf("%s %d %d %d %016llx\n",k.name,games,strokes,steps,(unsigned long long)signature);
    return 0;
}
