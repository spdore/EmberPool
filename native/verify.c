#include "kernel.h"
#include <stdio.h>
#include <assert.h>
#include <time.h>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
static double seconds(void){
    LARGE_INTEGER c,f;
    QueryPerformanceCounter(&c);
    QueryPerformanceFrequency(&f);
    return (double)c.QuadPart/f.QuadPart;
}
#else
static double seconds(void){
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC,&t);
    return t.tv_sec+t.tv_nsec*1e-9;
}
#endif
static uint32_t seed=9374;
static float randf(void){
    seed^=seed<<13;seed^=seed>>17;seed^=seed<<5;
    return (float)(int32_t)seed/2147483648.f;
}
static Bounds8 blocks[260];
static float planes[24];
static uint8_t visible[260],ref[260];
static void compare(Kernel k){
    seed=780322;
    Positions p;
    init_positions(&p);
    for(int t=0;t<100000;t++){
        unsigned n=t%23;
        double dia=t&1?.05715:.0525;
        for(unsigned i=0;i<32;i++) {
            if(i>=n || randf()>.85)hidden_slot(&p,i);
            else {p.x[i]=randf();p.z[i]=randf();}
        }
        if(t%3==1 && n>=2){
            p.x[n-2]=0; p.x[n-1]=dia;
            p.z[n-2]=p.z[n-1]=0;
            if(t%5==0)p.x[n-1]=nextafter(dia,0.);
        }
        assert(!!k.pairs(&p,n,dia*dia)==pairs_ref(&p,n,dia*dia));
    }
    for(unsigned i=0;i<260;i++)for(int j=0;j<8;j++){
        blocks[i].x[j]=randf()*4;
        blocks[i].y[j]=randf()*3;
        blocks[i].z[j]=randf()*5;
        blocks[i].r[j]=fabsf(randf());
    }
    for(int t=0;t<2500;t++){
        for(int j=0;j<24;j++)planes[j]=randf();
        unsigned n=t%261;
        memset(ref,42,sizeof ref);
        memset(visible,42,sizeof visible);
        k.cull(blocks,planes,visible,n);
        cull_ref(blocks,planes,ref,n);
        assert(memcmp(ref,visible,sizeof ref)==0);
    }
}
static volatile int sink;
static void bench(Kernel k){
    Positions p;
    init_positions(&p);
    for(int i=0;i<22;i++){p.x[i]=.1*(i%5);p.z[i]=.1*(i/5);}
    int n=500000,loops=12000;
    double pmin=1e8,cmin=1e8;
    for(int j=0;j<5;j++){
        double a=seconds();
        int count=0;
        for(int i=0;i<n;i++)count+=k.pairs(&p,22,.0525*.0525);
        sink=count;
        double b=seconds();
        for(int i=0;i<loops;i++){
            k.cull(blocks,planes,visible,260);
            sink=visible[0];
        }
        double c=seconds();
        pmin=fmin(pmin,(b-a)*1e9/n);
        cmin=fmin(cmin,(c-b)*1e6/loops);
    }
    printf("%-10s   pairs %8.2f ns / 22   frustum %8.3f us / 2080\n",k.name,pmin,cmin);
}
int main(void) {
    for(int level=0;level<=2;level++){
        Kernel k=select_kernel(level);
        if(level>0 && k.pairs==select_kernel(level-1).pairs)break;
        compare(k);
        bench(k);
    }
    puts("100000 collision and 2500 visibility cases per kernel passed");
    return 0;
}
