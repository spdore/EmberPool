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
    _Alignas(64) float x[8];
    float y[8], z[8], r[8];
} Bounds8;
_Static_assert(offsetof(Positions,z)==256 && sizeof(Positions)==512, "positions ABI");
_Static_assert(offsetof(Bounds8,r)==96 && sizeof(Bounds8)==128, "bounds ABI");

typedef int (*Pairs)(const Positions*,unsigned,double);
typedef void (*Cull)(const Bounds8*,const float*,uint8_t*,unsigned);
typedef struct {Pairs pairs; Cull cull; const char *name;} Kernel;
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
static void cull_ref(const Bounds8 *b,const float *planes,uint8_t *visible,unsigned n) {
    for(unsigned i=0;i<n;i++){
        unsigned bits=255;
        for(unsigned j=0;j<8;j++)for(unsigned k=0;k<24;k+=4) {
            const float *p=planes+k;
            float dist=(b[i].x[j]*p[0]+b[i].y[j]*p[1])+(b[i].z[j]*p[2]+p[3]);
            if(dist < -b[i].r[j])bits &= ~(1u<<j);
        }
        visible[i]=(uint8_t)bits;
    }
}
#if defined(__x86_64__)
int ember_pairs_sse2(const Positions*,unsigned,double);
int ember_pairs_avx2(const Positions*,unsigned,double);
int ember_has_avx2(void);
void ember_cull_sse2(const Bounds8*,const float*,uint8_t*,unsigned);
void ember_cull_avx2(const Bounds8*,const float*,uint8_t*,unsigned);
#elif defined(__aarch64__)
int ember_pairs_neon(const Positions*,unsigned,double);
void ember_cull_neon(const Bounds8*,const float*,uint8_t*,unsigned);
#endif
static Kernel select_kernel(int level) {
    if(level<=0)return (Kernel){pairs_ref,cull_ref,"reference"};
#if defined(__x86_64__)
    if(level>=2 && ember_has_avx2())return (Kernel){ember_pairs_avx2,ember_cull_avx2,"AVX2"};
    return (Kernel){ember_pairs_sse2,ember_cull_sse2,"SSE2"};
#elif defined(__aarch64__)
    return (Kernel){ember_pairs_neon,ember_cull_neon,"NEON"};
#else
    return (Kernel){pairs_ref,cull_ref,"reference"};
#endif
}
#endif
