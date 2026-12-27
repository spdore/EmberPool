#include "kernel.h"
#include "regions.h"
#include "pages.h"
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
static void check_regions(void){
    static TileMask a,b,found;
    static RectStamp out[MAX_SPANS];
    for(int t=0;t<800;t++){
        int cols=t<4?MAX_COLS:t%MAX_COLS+1,rows=t<4?MAX_ROWS:t%MAX_ROWS+1;
        int words=(cols+63)/64;
        for(int y=0;y<rows;y++)for(int w=0;w<words;w++){
            uint64_t live=UINT64_MAX>>((w==words-1)?(64*words-cols):0);
            randf();
            a[y][w]=seed;
            randf();
            a[y][w]|=(uint64_t)seed<<32;
            randf();
            b[y][w]=seed;
            randf();
            b[y][w]|=(uint64_t)seed<<32;
            if(t==0){a[y][w]=UINT64_MAX;b[y][w]=0;}
            if(t==1){a[y][w]=UINT64_C(0x5555555555555555)<<(y&1);b[y][w]=0;}
            if(t==2){a[y][w]=0xf;b[y][w]=UINT64_C(0xf)<<60;}
            if(t==3){a[y][w]=0;b[y][w]=0;}
            if((t&7)==7 && y){a[y][w]=a[y-1][w];b[y][w]=b[y-1][w];}
            a[y][w]&=live;b[y][w]&=live;
            found[y][w]=0;
        }
        unsigned n=merge_regions(out,a,b,rows,cols,1,1);
        assert(n<=MAX_SPANS);
        if(t==0)assert(n==1);
        if(t==1)assert(n==MAX_SPANS);
        if(t==2)assert(n==ROW_WORDS+1);
        if(t==3)assert(!n);
        for(unsigned i=0;i<n;i++){
            RectStamp q=out[i];
            assert(q.x0>=-1 && q.x0<q.x1 && q.x1<cols && q.y0>=-1 && q.y0<q.y1 && q.y1<rows);
            for(int y=q.y0+1;y<=q.y1;y++)for(int x=q.x0+1;x<=q.x1;x++){
                uint64_t bit=UINT64_C(1)<<(x&63);
                assert(!(found[y][x/64]&bit));
                found[y][x/64]|=bit;
            }
        }
        for(int y=0;y<rows;y++)for(int w=0;w<words;w++)assert(found[y][w]==(a[y][w]|b[y][w]));
    }
    puts("800 overlapping tile masks reconstructed without gaps or duplicate samples");
}
static ClipPlane planes[6];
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
        unsigned mask=(1u<<n)-1u;
        assert(!!k.moving(&p,n,dia*dia,mask)==pairs_ref(&p,n,dia*dia));
        mask=n && t%4==0 ? (1u<<(n-1)) : (t%4==1?1u:t%4==2?seed:0u)&mask;
        assert(!!k.moving(&p,n,dia*dia,mask)==moving_ref(&p,n,dia*dia,mask));
    }
    for(unsigned t=0;t<50000;t++){
        unsigned n=t%23;
        Neighbours a={0};
        a.live=(1u<<n)-1u;
        float cut=(t&1?.028575f:.02625f)*6.5f;
        a.limit2=cut*cut;
        for(unsigned i=0;i<24;i++){
            a.x[i]=randf()*.4f;
            a.z[i]=randf()*.3f;
            if(randf()>.7f)a.live&=~(1u<<i);
            a.nearby[i]=0xdeadcafeu;
        }
        if(n>=2){
            a.x[0]=0.;a.x[n-1]=t%3?cut:nextafterf(cut,0.);
            a.z[0]=a.z[n-1]=0.;
        }
        Neighbours b=a;
        nearby_ref(&a,n);
        k.nearby(&b,n);
        assert(!memcmp(a.nearby,b.nearby,sizeof a.nearby));
        assert(!memcmp(a.x,b.x,sizeof a.x)&&!memcmp(a.z,b.z,sizeof a.z));
    }
    for(unsigned i=0;i<260;i++)for(int j=0;j<8;j++){
        float x=randf()*4,y=randf()*3,z=randf()*5;
        float a=fabsf(randf()),b=fabsf(randf()),c=fabsf(randf());
        blocks[i].x[0][j]=x+a;blocks[i].x[1][j]=x-a;
        blocks[i].y[0][j]=y+b;blocks[i].y[1][j]=y-b;
        blocks[i].z[0][j]=z+c;blocks[i].z[1][j]=z-c;
    }
    for(int t=0;t<2500;t++){
        for(int j=0;j<6;j++){
            float x=randf(),y=randf(),z=randf(),d=randf();
            planes[j]=clip_plane(t%7?x:0.f,t%11?y:0.f,t%13?z:0.f,t%17?d:0.f);
        }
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
    Neighbours cells={.limit2=.034f,.live=0x3fffff};
    for(int i=0;i<22;i++){cells.x[i]=(float)p.x[i];cells.z[i]=(float)p.z[i];}
    double pmin=1e8,cmin=1e8,bmin=1e8,mmin=1e8;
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
        for(int i=0;i<n/5;i++)k.nearby(&cells,22);
        sink=cells.nearby[7];
        bmin=fmin(bmin,(seconds()-c)*5e9/n);
        double d=seconds();
        count=0;
        for(int i=0;i<n;i++)count+=k.moving(&p,22,.0525*.0525,1u<<(i%22));
        sink=count;
        mmin=fmin(mmin,(seconds()-d)*1.e9/n);
        pmin=fmin(pmin,(b-a)*1e9/n);
        cmin=fmin(cmin,(c-b)*1e6/loops);
    }
    printf("%-10s   pairs %8.2f ns / 22   one moving %8.2f ns / 22   frustum %8.3f us / 2080   neighbours %8.2f ns / 22\n",k.name,pmin,mmin,cmin,bmin);
}
static void check_pages(void){
    static PageMap p;
    static TileMask request,seen;
    static RectStamp rect[PAGE_LIMIT];
    static int atlas[PAGE_LIMIT];
    unsigned overflow=0;
    // Deliberately cross both word boundaries, partial top/right tiles,
    // camera changes and many frames where eviction and reuse interleave.
    for(int j=0;j<960;j++){
        int w=j<320?8323:j<640?7680:2394,h=j<320?2213:j<640?4320:1446;
        int cols=(w+63)>>6,rows=(h+63)>>6;
        unsigned edge=j<320?17:j<640?48:12;
        if(!(j%320)){page_reset(&p,edge);memset(atlas,0xff,sizeof atlas);}
        int side=(int)edge*64;
        memset(request,0,sizeof request);
        unsigned count=(j%11)?edge*edge/2:edge*edge*3;
        for(unsigned q=0;q<count;q++){
            randf();
            int x=(seed&65535)%cols,y=(seed>>16)%rows;
            request[y][x>>6]|=UINT64_C(1)<<(x&63);
        }
        int n=page_batch(&p,request,rect,w,h,1);
        if(n<0){
            overflow++;
            assert(p.left==edge*edge);
            assert(!page_batch(&p,request,rect,w,h,0));
            continue;
        }
        for(int save=1;save>=0;save--){
            if(!save)n=page_batch(&p,request,rect,w,h,0);
            assert(n>=0 && n<=PAGE_LIMIT);
            memset(seen,0,sizeof seen);
            const int dw=save?side:w,dh=save?side:h;
            for(int i=0;i<n;i++){
                RectStamp b=rect[i];
                int x0=lroundf((1+b.x0)*dw*.5f),y0=lroundf((1-b.y1)*dh*.5f);
                int x1=lroundf((1+b.x1)*dw*.5f),y1=lroundf((1-b.y0)*dh*.5f);
                assert(x0>=0 && y0>=0 && x0<x1 && y0<y1 && x1<=dw && y1<=dh);
                int oy=(int)b.pad[1],ox=(int)b.pad[0];
                int bottom=save?y1+oy:y1,ay=save?y0:y0+oy;
                assert(bottom<=h && bottom>0 && (h-bottom)%64==0 && y1-y0==(bottom>64?64:bottom));
                assert(ay>=0 && ay<side && ay%64==0);
                int y=(h-bottom)/64;
                for(int dx=x0;dx<x1;dx+=64){
                    int ax=save?dx:dx+ox,left=save?dx+ox:dx;
                    assert(left>=0 && left<w && left%64==0 && ax>=0 && ax<side && ax%64==0);
                    assert(x1-dx>=64?left+64<=w:left+x1-dx==w);
                    int x=left/64,k=ay/64*edge+ax/64;
                    uint64_t bit=UINT64_C(1)<<(x&63);
                    assert(!(seen[y][x>>6]&bit) && (request[y][x>>6]&bit));
                    seen[y][x>>6]|=bit;
                    if(save)atlas[k]=y*cols+x;
                    else assert(atlas[k]==y*cols+x);
                }
            }
            if(!save)assert(!memcmp(seen,request,sizeof seen));
        }
        assert(!page_batch(&p,request,rect,w,h,1));
    }
    assert(overflow>50 && overflow==p.overflow);
    printf("960 page transitions, %u forced overflows, all retained samples accounted for\n",overflow);
}
int main(void) {
    check_pages();
    check_regions();
    for(int level=0;level<=2;level++){
        Kernel k=select_kernel(level);
        if(level>0 && k.pairs==select_kernel(level-1).pairs)break;
        compare(k);
        bench(k);
    }
    puts("100000 collision, 200000 motion, 50000 neighbour and 2500 visibility cases per kernel passed");
    return 0;
}
