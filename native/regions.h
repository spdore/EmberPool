#ifndef EMBER_REGIONS_H
#define EMBER_REGIONS_H
#include <stdint.h>
#define MAX_COLS 192
#define MAX_ROWS 144
#define ROW_WORDS (MAX_COLS/64)
#define MAX_SPANS (MAX_ROWS*((MAX_COLS+1)/2))
typedef struct {float x0,y0,x1,y1,pad[4];} RectStamp;
typedef uint64_t TileMask[MAX_ROWS][ROW_WORDS];
_Static_assert(MAX_SPANS<=UINT16_MAX && MAX_COLS%64==0,"Tile index range");

// Each left edge remembers the last run on that column. Extend only when
// the run directly below ended at the same column. A row with many separate
// regions can now merge vertically without a sweep over the previous row.
static unsigned merge_regions(RectStamp *rect,const TileMask a,const TileMask b,
                              int rows,int cols,float sx,float sy){
    struct Row {uint16_t top,right,index;} seen[MAX_COLS]={0};
    unsigned n=0;
    int words=(cols+63)>>6;
    for(int y=0;y<rows;y++){
        int x=-1;
        for(int w=0;w<words;w++){
            uint64_t bits=a[y][w]|b[y][w];
            while(bits){
                // Adding the low bit clears the whole run, even when it
                // reaches the end of the machine word. Never shift by 64.
                uint64_t rise=bits+(bits&-bits);
                if(x<0)x=64*w+__builtin_ctzll(bits);
                bits&=rise;
                if(!rise && w+1<words && ((a[y][w+1]|b[y][w+1])&1))break;
                int end=64*w+(rise?__builtin_ctzll(rise):64);
                struct Row *prev=seen+x;
                float top=(y+1)*sy-1;
                if(prev->top==y && prev->right==end)rect[prev->index].y1=top;
                else{
                    prev->index=n;
                    prev->right=end;
                    rect[n++]=(RectStamp){x*sx-1,y*sy-1,end*sx-1,top,{0}};
                }
                prev->top=y+1;
                x=-1;
            }
        }
    }
    return n;
}
#endif
