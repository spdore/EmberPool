#ifndef EMBER_PAGES_H
#define EMBER_PAGES_H
#include "regions.h"
#include <string.h>

// Each resident bit guarantees a clean 64 x 64 patch at the corresponding
// slot. During one frame restore the old damage, retire slots no longer
// covered by any dynamic surface, then capture only previously unseen tiles.
// Packed x and y avoid a division in the copy loop.
enum { PAGE_EDGE=64, PAGE_MAX=48, PAGE_LIMIT=PAGE_MAX*PAGE_MAX };
typedef struct {
    TileMask resident;
    uint16_t slot[MAX_ROWS][MAX_COLS],stack[PAGE_LIMIT];
    unsigned edge,left,peak,overflow,demand;
} PageMap;
static void page_reset(PageMap *p,unsigned edge){
    p->edge=edge;
    p->left=0;
    memset(p->resident,0,sizeof p->resident);
    for(unsigned y=edge;y--;)
        for(unsigned x=edge;x--;)p->stack[p->left++]=(uint16_t)(y*64+x);
}
// Fresh slots are always clean on the source image. Adjacent copies can
// share a quad when they are also adjacent within a destination row.
static int page_batch(PageMap *p,const TileMask need,RectStamp *out,int w,int h,int save){
    const int cols=(w+PAGE_EDGE-1)/PAGE_EDGE,rows=(h+PAGE_EDGE-1)/PAGE_EDGE;
    const int words=(cols+63)>>6,side=(int)p->edge*PAGE_EDGE;
    const float sx=2.f/(save?side:w),sy=2.f/(save?side:h);
    if(save){
        for(int y=rows-1;y>=0;y--)for(int k=words-1;k>=0;k--){
            uint64_t discard=p->resident[y][k]&~need[y][k];
            while(discard){
                int b=63-__builtin_clzll(discard);
                p->stack[p->left++]=p->slot[y][64*k+b];
                discard^=UINT64_C(1)<<b;
            }
        }
    }
    int n=0;
    for(int y=0;y<rows;y++){
        int bottom=h-y*PAGE_EDGE,top=bottom>PAGE_EDGE?bottom-PAGE_EDGE:0;
        int prev_x=-2,prev_slot=-2;
        for(int k=0;k<words;k++){
            const uint64_t old=p->resident[y][k];
            uint64_t active=need[y][k]&(save?~old:old);
            if(save)p->resident[y][k]=need[y][k];
            while(active){
                const int x=64*k+__builtin_ctzll(active);
                active&=active-1;
                if(save){
                    if(!p->left){
                        ++p->overflow;
                        unsigned needed=0;
                        for(int j=0;j<rows;j++)for(int a=0;a<words;a++)
                            needed+=__builtin_popcountll(need[j][a]);
                        if(needed>p->demand)p->demand=needed;
                        // An oversized footprint forces a full redraw. Do
                        // not expose a partially written map to the next frame.
                        page_reset(p,p->edge);
                        return -1;
                    }
                    p->slot[y][x]=p->stack[--p->left];
                }
                const int slot=p->slot[y][x],ax=(slot&63)*PAGE_EDGE,ay=(slot>>6)*PAGE_EDGE;
                const int left=x*PAGE_EDGE,dx=save?ax:left,dy=save?ay:top;
                const int width=left+PAGE_EDGE>w?w-left:PAGE_EDGE;
                if(prev_x+1==x && prev_slot+1==slot){
                    out[n-1].x1=(dx+width)*sx-1;
                }else{
                    int ox=save?left-ax:ax-left,oy=save?top-ay:ay-top;
                    out[n++]=(RectStamp){dx*sx-1,1-(dy+bottom-top)*sy,(dx+width)*sx-1,1-dy*sy,{ox,oy}};
                }
                prev_x=x;prev_slot=slot;
            }
        }
    }
    unsigned used=p->edge*p->edge-p->left;
    if(p->peak<used)p->peak=used;
    return n;
}
#endif
