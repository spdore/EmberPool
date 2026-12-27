#ifndef EMBER_RASTER_H
#define EMBER_RASTER_H
// EPX1. Each channel has its own palette of residual distributions. The
// lookup result contains the symbol, its rank and the next state multiplier.
// Only immutable embedded assets reach this decoder.
enum {PIXEL_TABLES=10,PIXEL_SCALE=2048,PIXEL_LOW=1<<23};
static int expand_plane(const uint8_t **data,const uint8_t *end,uint8_t *p,
                        size_t n,size_t w,uint32_t *table,const int8_t *level){
    const uint8_t *src=*data;
    if(end-src<2)return 0;
    unsigned groups=*src++,threshold=*src++;
    if(!groups){memset(p,threshold,n);*data=src;return 1;}
    if(groups>PIXEL_TABLES || threshold<3 || end-src<75)return 0;
    size_t bytes=word32(src),raw=word32(src+4);
    uint32_t x=word32(src+8);
    if(x<PIXEL_LOW || x>INT32_MAX)return 0;
    const uint8_t *map=src+12;
    for(int i=0;i<63;i++)if(map[i]>=groups)return 0;
    src=map+63;
    for(unsigned g=0;g<groups;g++){
        unsigned used=0;
        if(src==end)return 0;
        unsigned count=*src++;
        if(!count || end-src<3*count)return 0;
        uint32_t *out=table+g*PIXEL_SCALE;
        for(unsigned k=0;k<count;k++){
            unsigned token=src[0],freq=word16(src+1);
            src+=3;
            if(!freq || used+freq>PIXEL_SCALE)return 0;
            for(unsigned j=0;j<freq;j++)out[used+j]=(freq<<19)|(j<<8)|token;
            used+=freq;
        }
        if(used!=PIXEL_SCALE)return 0;
    }
    if((size_t)(end-src)<bytes+raw)return 0;
    const uint8_t *limit=src+bytes,*extra=limit,*stop=limit+raw;
    for(size_t i=0;i<n;){
        int a=i?p[i-1]:0,b=i>=w?p[i-w]:a;
        int c=i>w?p[i-w-1]:a,d=i>=w?p[i-w+1]:a;
        int key=level[a-c]*25+level[b-c]*5+level[d-b];
        unsigned v=table[map[abs(key)]*PIXEL_SCALE+(x&2047)];
        x=(v>>19)*(x>>11)+((v>>8)&2047);
        while(x<PIXEL_LOW){
            if(src==limit)return 0;
            x=(x<<8)|*src++;
        }
        int token=v&255;
        if(token<127){
            int lo=a<b?a:b,hi=a>b?a:b;
            int mid=c>=hi?lo:c<=lo?hi:a+b-c;
            int delta=(token>>1)^-(token&1);
            p[i++]=(uint8_t)(key<0?mid-delta:mid+delta);
        }else if(token==127){
            if(extra==stop)return 0;
            p[i++]=*extra++;
        }else {
            size_t length=threshold+(token&63);
            if((token&63)==62){
                for(unsigned shift=0;;shift+=7){
                    if(shift>21 || extra==stop)return 0;
                    unsigned more=*extra++;
                    length+=(more&127u)<<shift;
                    if(!(more&128))break;
                }
            }
            if((token&63)==63 || !i || length>n-i)return 0;
            if(token<192)memset(p+i,a,length);
            else{
                if(i<w)return 0;
                for(size_t j=0;j<length;j+=w)
                    memcpy(p+i+j,p+i+j-w,length-j<w?length-j:w);
            }
            i+=length;
        }
    }
    *data=stop;
    return x==PIXEL_LOW && src==limit && extra==stop;
}
static int raster_file(const void *src,size_t size){
    return size>=9 && !memcmp(src,"EPX1",4);
}
static uint8_t *unpack_raster(const uint8_t *src,size_t size,int *width,int *height){
    if(!raster_file(src,size))return NULL;
    size_t w=word16(src+4),h=word16(src+6),n=w*h;
    unsigned flags=src[8];
    if(w<2 || w>8192 || !h || h>8192 || n>8388608 || (flags&~6u))return NULL;
    *width=(int)w;*height=(int)h;
    uint32_t *table=allocate(PIXEL_TABLES*PIXEL_SCALE*sizeof *table);
    uint8_t *p=allocate(n*4);
    int8_t level[511];
    for(int i=-255;i<=255;i++)level[i+255]=(int8_t)(i<-2?-2:i>2?2:i);
    const uint8_t *at=src+9;
    int valid=1;
    for(int j=0;j<4 && valid;j++)
        valid=expand_plane(&at,src+size,p+j*n,n,w,table,level+255);
    free(table);
    if(!valid || at!=src+size){free(p);return NULL;}
    // Use contiguous byte planes. Keep the inner loop independent of
    // symbols and context tables so the channel interleave can use SIMD.
    if(flags&2)for(size_t i=0;i<n;i++)p[i+n]+=p[i]-128;
    if(flags&4)for(size_t i=0;i<n;i++)p[i+n*2]+=p[i+n]-128;
    uint8_t *rgba=allocate(n*4);
    for(size_t i=0;i<n;i++){
        rgba[i*4]=p[i];rgba[i*4+1]=p[i+n];
        rgba[i*4+2]=p[i+2*n];rgba[i*4+3]=p[i+3*n];
    }
    free(p);
    return rgba;
}
#endif
