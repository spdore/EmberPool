#ifndef EMBER_ARCHIVE_H
#define EMBER_ARCHIVE_H
// The executable owns packed texture memory. Other resources are decoded once
// into a contiguous arena and indexed without filenames on the filesystem.
typedef struct {const uint8_t *p; uint32_t n;} Asset;
typedef struct {const char *key;Asset data;} DirectoryItem;
static DirectoryItem directory[512];
static uint8_t *archive_heap;
static unsigned file_count;
static inline uint32_t word32(const void *p){
    uint32_t w;memcpy(&w,p,sizeof w);return w;
}
static inline uint16_t word16(const void *p){
    uint16_t w;memcpy(&w,p,sizeof w);return w;
}
static DirectoryItem *find_asset(const char *name){
    uint32_t hash=0;
    for(const unsigned char *c=(const unsigned char*)name;*c;c++)hash=hash*33+*c;
    unsigned slot=hash&511;
    while(directory[slot].key && strcmp(directory[slot].key,name)!=0)slot=(slot+1)&511;
    return directory+slot;
}
static Asset asset(const char *name){
    DirectoryItem *item=find_asset(name);
    if(!item->key)fatal("Missing asset %s",name);
    return item->data;
}
static int decode_entropy(const uint8_t *src,size_t n,uint8_t *out,size_t bytes){
    uint8_t symbols[4096];
    uint16_t freq[256],offset[256];
    unsigned total=0;
    if(n<516)return 0;
    for(unsigned i=0;i<256;i++){
        offset[i]=total;freq[i]=word16(src+2*i);
        if(total+freq[i]>4096)return 0;
        memset(symbols+total,i,freq[i]);
        total+=freq[i];
    }
    uint32_t x=word32(src+512);
    if(total!=4096 || x<(1u<<23) || x>INT32_MAX)return 0;
    const uint8_t *p=src+516,*end=src+n;
    for(size_t j=0;j<bytes;j++){
        unsigned slot=x&4095u;
        uint8_t v=symbols[slot];
        out[j]=v;
        x=freq[v]*(x>>12)+slot-offset[v];
        while(x<(1u<<23)){
            if(p==end)return 0;
            x=(x<<8)|*p++;
        }
    }
    return p==end && x==(1u<<23);
}
static int expand_runs(const uint8_t *src,size_t n,uint8_t *out,size_t bytes){
    size_t i=0,j=0;
    while(i<n){
        unsigned tag=src[i++];
        if(tag<128){
            unsigned len=tag+1;
            if(len>n-i || len>bytes-j)return 0;
            memcpy(out+j,src+i,len);
            i+=len;j+=len;continue;
        }
        if(i>=n)return 0;
        unsigned d=1+src[i++],len=(tag&63u)+4;
        if(tag&64u){
            if(i>=n)return 0;
            d+=(unsigned)src[i++]<<8;
        }
        if(len==67){
            for(unsigned shift=0;;shift+=7){
                if(i>=n||shift>21)return 0;
                unsigned b=src[i++];
                len+=(b&127u)<<shift;
                if(!(b&128u))break;
            }
        }
        if(d>j||len>bytes-j)return 0;
        if(d==1)memset(out+j,out[j-1],len);
        else if(d>=len)memcpy(out+j,out+j-d,len);
        else{
            // A run may reference itself. Double the written prefix each
            // time so the source and destination of memcpy never overlap.
            unsigned prefix=d;
            memcpy(out+j,out+j-d,d);
            while(prefix<len){
                unsigned copy=len-prefix<prefix?len-prefix:prefix;
                memcpy(out+j+prefix,out+j,copy);
                prefix+=copy;
            }
        }
        j+=len;
    }
    return j==bytes;
}
static inline void interleave(uint8_t *dst,const uint8_t *src,size_t n,unsigned stride){
    // Tile the transpose so the destination remains in L1 across columns.
    for(size_t i=0;i<n;i+=256){
        size_t end=i+256<n?i+256:n;
        for(unsigned k=0;k<stride;k++){
            const uint8_t *p=src+n*k;
            for(size_t j=i;j<end;j++)dst[j*stride+k]=p[j];
        }
    }
}
static inline void restore_delta(uint8_t *dst,const uint8_t *src,size_t n,unsigned stride){
    uint16_t value=0;
    for(size_t i=0;i<n;i++){
        uint16_t v=src[i]+256u*src[n+i];
        value+=(v>>1)^-(int)(v&1u);
        memcpy(dst+i*stride,&value,2);
    }
}
static int unpack_fields(uint8_t *dst,const uint8_t *src,size_t bytes,unsigned layout){
    if(layout==0){memcpy(dst,src,bytes);return 1;}
    if(layout==1){
        if(bytes<16)return 0;
        size_t vertices=word32(src),indices=word32(src+4),items=word32(src+12);
        unsigned stride=word16(src+10);
        if(!stride)stride=36;
        if(stride!=20 && stride!=28 && stride!=36)return 0;
        size_t at=16+stride*vertices,inst=at+((indices*2+3)&~(size_t)3);
        if(vertices>65535||indices>1000000||items>1024||inst+items*40+96*((items+7)/8)!=bytes)return 0;
        memcpy(dst,src,16);
        interleave(dst+16,src+16,vertices,stride);
        restore_delta(dst+at,src+at,indices,2);
        memcpy(dst+at+indices*2,src+at+indices*2,bytes-at-indices*2);
        interleave(dst+inst,src+inst,items,40);
        return 1;
    }
    if(layout==2){
        if(bytes&1)return 0;
        restore_delta(dst,src,bytes/2,2);
        return 1;
    }
    if(layout==3){
        if(bytes<4 || (bytes-4)%6)return 0;
        size_t count=(bytes-4)/6;
        memcpy(dst,src,4);
        interleave(dst+4,src+4,count,6);
        restore_delta(dst+4,src+4,count,6);
        return 1;
    }
    return 0;
}
static int index_assets(const uint8_t *p,size_t n,uint8_t *dst){
    for(size_t i=0;i<n;){
        if(n-i<32 || !memchr(p+i,0,28) || !p[i] || file_count>=384)return 0;
        const char *name=(const char*)(p+i);
        uint32_t tag=word32(p+i+28),bytes=tag&0x0fffffff,mode=tag>>28;
        size_t length=32+((bytes+7u)&~7u);
        if(!bytes || length>n-i)return 0;
        const uint8_t *data=p+i+32;
        if(dst){
            memcpy(dst+i,p+i,32);
            if(!unpack_fields(dst+i+32,data,bytes,mode))return 0;
            data=dst+i+32;
            name=(const char*)(dst+i);
        }else if(mode)return 0;
        DirectoryItem *slot=find_asset(name);
        if(slot->key)return 0;
        *slot=(DirectoryItem){name,{data,bytes}};
        file_count++;
        i+=length;
    }
    return 1;
}
static void open_archive(const uint8_t *data,size_t size){
    if(size<32||memcmp(data,"EMBER03",8))fatal("Unknown archive version");
    size_t output=word32(data+8),lz=word32(data+12),compressed=word32(data+16),raw=word32(data+20);
    if(output>(32u<<20)||lz>(32u<<20)||raw+compressed+32!=size)fatal("Archive size");
    uint8_t *scratch=allocate(lz+output);
    archive_heap=allocate(output);
    if(!decode_entropy(data+32+raw,compressed,scratch,lz) ||
       !expand_runs(scratch,lz,scratch+lz,output) ||
       !index_assets(data+32,raw,NULL) ||
       !index_assets(scratch+lz,output,archive_heap) || file_count!=word32(data+24))fatal("Invalid archive");
    free(scratch);
}
static void check_archive(void){
    FILE *in=_wfopen(L"work/native/unpacked.bin",L"rb");
    if(!in)fatal("Build with CHECK_PACK=1");
    uint8_t header[32],temp[8192];
    unsigned total=0;
    for(unsigned i=0;i<file_count;i++){
        if(fread(header,1,32,in)!=32||!memchr(header,0,28))fatal("Reference header");
        Asset a=asset((const char*)header);
        if(a.n!=word32(header+28))fatal("Asset size");
        for(size_t j=0;j<a.n;j+=sizeof temp){
            size_t n=a.n-j<sizeof temp?a.n-j:sizeof temp;
            if(fread(temp,1,n,in)!=n||memcmp(a.p+j,temp,n))fatal("Asset byte mismatch %s",header);
        }
        total+=a.n;
    }
    if(fgetc(in)!=EOF)fatal("Missing assets");
    fclose(in);
    log_line("Archive passed: %u files, %u identical bytes",file_count,total);
}
#endif
