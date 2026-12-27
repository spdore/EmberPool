#ifndef EMBER_KERNEL_H
#define EMBER_KERNEL_H
#include <stdint.h>
#include <stddef.h>
#include <math.h>
#include <string.h>

// The first eight cache lines hold all of the positions, including padding.
// A full rack fits in the same data layout on all three architectures.
typedef struct {
    _Alignas(64) double x[32];
    double z[32];
} Positions;
typedef struct {
    _Alignas(64) float x[2][8];
    float y[2][8],z[2][8];
} Bounds8;
typedef struct {
    _Alignas(64) float c[4];
    uint32_t x,y,z,pad;
    float w[8];
} ClipPlane;
static inline ClipPlane clip_plane(float x,float y,float z,float w){
    // Byte offsets to the three supporting coordinates. Shared by all
    // batches for a view, with no sign branches in the inner loop.
    return (ClipPlane){{x,y,z,w},x<0.f?32:0,y<0.f?96:64,z<0.f?160:128,0,{w,w,w,w,w,w,w,w}};
}
_Static_assert(offsetof(Positions,z)==256 && sizeof(Positions)==512, "positions ABI");
_Static_assert(offsetof(Bounds8,z)==128 && sizeof(Bounds8)==192, "bounds ABI");
_Static_assert(offsetof(ClipPlane,x)==16 && offsetof(ClipPlane,w)==32 && sizeof(ClipPlane)==64, "plane ABI");

typedef int (*Pairs)(const Positions*,unsigned,double);
typedef int (*MovingPairs)(const Positions*,unsigned,double,uint32_t);
typedef void (*Cull)(const Bounds8*,const ClipPlane*,uint8_t*,unsigned);
typedef struct {
    _Alignas(64) float x[24];
    float z[24];
    uint32_t nearby[24];
    float limit2;
    uint32_t live;
} Neighbours;
_Static_assert(offsetof(Neighbours,z)==96 && offsetof(Neighbours,nearby)==192 &&
               offsetof(Neighbours,limit2)==288 && offsetof(Neighbours,live)==292,"neighbour ABI");
typedef void (*FindNearby)(Neighbours*,unsigned);
typedef struct {Pairs pairs; Cull cull; FindNearby nearby; MovingPairs moving; const char *name;} Kernel;
static void nearby_ref(Neighbours *b,unsigned n){
    for(unsigned i=0;i<n;i++){
        unsigned bits=0;
        for(unsigned j=0;j<n;j++){
            float x=b->x[i]-b->x[j],z=b->z[i]-b->z[j];
            if(x*x+z*z<b->limit2)bits|=1u<<j;
        }
        b->nearby[i]=bits&b->live;
    }
}
static inline void hidden_slot(Positions *p,unsigned i) {
    p->x[i]=512.+i;
    p->z[i]=0.;
}
static inline void init_positions(Positions *p) {
    for(int i=0;i<32;i++)hidden_slot(p,i);
}
static int pairs_ref(const Positions *p,unsigned n,double d2) {
    for(unsigned i=0;i<n;i++) for(unsigned j=i+1;j<n;j++){
        double x=p->x[j]-p->x[i],z=p->z[j]-p->z[i];
        if(x*x+z*z<d2)return 1;
    }
    return 0;
}
// Test exactly those pairs with at least one moved endpoint. n <= 22,
// mask < 1<<n and all unused lanes have distinct hidden positions.
static int moving_ref(const Positions *p,unsigned n,double d2,uint32_t mask){
    while(mask){
        unsigned i=__builtin_ctz(mask);
        for(unsigned j=0;j<n;j++)if(i!=j){
            double x=p->x[j]-p->x[i],z=p->z[j]-p->z[i];
            if(x*x+z*z<d2)return 1;
        }
        mask&=mask-1;
    }
    return 0;
}
static void cull_ref(const Bounds8 *b,const ClipPlane *planes,uint8_t *visible,unsigned n) {
    for(unsigned i=0;i<n;i++){
        unsigned bits=255;
        for(unsigned j=0;j<8;j++)for(unsigned k=0;k<6;k++) {
            const float *p=planes[k].c;
            float x=b[i].x[p[0]<0][j],y=b[i].y[p[1]<0][j],z=b[i].z[p[2]<0][j];
            float dist=(x*p[0]+y*p[1])+(z*p[2]+p[3]);
            if(dist<0.f)bits&=~(1u<<j);
        }
        visible[i]=(uint8_t)bits;
    }
}
#if defined(__x86_64__)
int ember_pairs_sse2(const Positions*,unsigned,double);
int ember_pairs_avx2(const Positions*,unsigned,double);
int ember_moving_sse2(const Positions*,unsigned,double,uint32_t);
int ember_moving_avx2(const Positions*,unsigned,double,uint32_t);
int ember_has_avx2(void);
void ember_cull_sse2(const Bounds8*,const ClipPlane*,uint8_t*,unsigned);
void ember_cull_avx2(const Bounds8*,const ClipPlane*,uint8_t*,unsigned);
void ember_nearby_sse2(Neighbours*,unsigned);
void ember_nearby_avx2(Neighbours*,unsigned);
#elif defined(__aarch64__)
int ember_pairs_neon(const Positions*,unsigned,double);
int ember_moving_neon(const Positions*,unsigned,double,uint32_t);
void ember_cull_neon(const Bounds8*,const ClipPlane*,uint8_t*,unsigned);
void ember_nearby_neon(Neighbours*,unsigned);
#endif
static Kernel select_kernel(int level) {
    if(level<=0)return (Kernel){pairs_ref,cull_ref,nearby_ref,moving_ref,"reference"};
#if defined(__x86_64__)
    if(level>=2 && ember_has_avx2())return (Kernel){ember_pairs_avx2,ember_cull_avx2,ember_nearby_avx2,ember_moving_avx2,"AVX2"};
    return (Kernel){ember_pairs_sse2,ember_cull_sse2,ember_nearby_sse2,ember_moving_sse2,"SSE2"};
#elif defined(__aarch64__)
    return (Kernel){ember_pairs_neon,ember_cull_neon,ember_nearby_neon,ember_moving_neon,"NEON"};
#else
    return (Kernel){pairs_ref,cull_ref,nearby_ref,moving_ref,"reference"};
#endif
}
#endif
