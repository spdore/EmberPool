#ifndef EMBER_TILES_H
#define EMBER_TILES_H
// At a fixed pose restore only the tiles dirtied by the last frame.
// Screen coordinates are bottom-up in clip space. The fragment shader reads
// native D32F and RGBA16F samples at exactly the same integer coordinates.
#define TILE 64
#define MAX_COLS 192
#define MAX_ROWS 144
#define ROW_WORDS (MAX_COLS/64)
typedef struct {float x0,y0,x1,y1,pad[4];} RectStamp;
typedef struct {double x0,y0,x1,y1;} Region;
typedef uint64_t TileMask[MAX_ROWS][ROW_WORDS];
typedef struct {uint64_t bits[ROW_WORDS]; int bottom,top;} TileRect;
static struct {
    Image color,depth;
    TileMask mask,shown[BACKBUFFERS],shadow;
    unsigned valid,live;
    TileRect ball[22];
    float objects[304-32];
    RectStamp spans[MAX_ROWS*((MAX_COLS+1)/2)];
    int w,h,ready,track,cols,rows,age,enabled,baked_bodies,depth_dirty;
    float pose[24];
    unsigned hits,misses;
} cache;
static void reset_cache(int w,int h){
    RELEASE(cache.color.r);RELEASE(cache.depth.r);
    cache.ready=cache.age=cache.track=cache.valid=cache.baked_bodies=0;
    cache.w=w;cache.h=h;
    cache.cols=(w+TILE-1)/TILE;
    cache.rows=(h+TILE-1)/TILE;
    if(!cache.enabled || (uint64_t)w*h*coverage>18000000 || cache.cols>MAX_COLS || cache.rows>MAX_ROWS)return;
    cache.color=image_alloc(w,h,HDR,1,1,D3D12_RESOURCE_FLAG_NONE,SAMPLING);
    cache.depth=image_alloc(w,h,DEPTH,1,1,D3D12_RESOURCE_FLAG_NONE,SAMPLING);
    read_view(14,cache.color);
    read_view(15,cache.depth);
    cache.ready=1;
}
// Keep the empty bounds beyond the guard band, or wholly off-screen
// objects would invalidate a tile along the nearest edge every frame.
static Region no_region(void){return (Region){gpu_w+TILE,gpu_h+TILE,-TILE,-TILE};}
static void include_point(Region *b,double x,double y,double z,double r){
    V3 q=sub3(v3(x,y,z),lens.eye);
    double a=dot3(lens.right,q),c=dot3(lens.up,q),d=dot3(lens.forward,q);
    double nd=lens.ortho?1.:1./fmax(.012,d-r),fd=lens.ortho?1.:1./fmax(.012,d+r);
    double left=.5*gpu_w*(1.+lens.sx*(a-r)*(a<r?nd:fd));
    double right=.5*gpu_w*(1.+lens.sx*(a+r)*(a> -r?nd:fd));
    double bottom=.5*gpu_h*(1.+lens.shift+lens.sy*(c-r)*(c<r?nd:fd));
    double top=.5*gpu_h*(1.+lens.shift+lens.sy*(c+r)*(c> -r?nd:fd));
    if(left<b->x0)b->x0=left;
    if(bottom<b->y0)b->y0=bottom;
    if(right>b->x1)b->x1=right;
    if(top>b->y1)b->y1=top;
}
static void include_flat(Region *b,double x,double y,double z,double r){
    include_point(b,x-r,y,z-r,0);include_point(b,x+r,y,z-r,0);
    include_point(b,x-r,y,z+r,0);include_point(b,x+r,y,z+r,0);
}
static TileRect footprint(Region b){
    int a=(int)clampd(floor((b.x0-3.)/TILE),0,cache.cols),c=(int)clampd(ceil((b.x1+3.)/TILE),0,cache.cols);
    int lo=(int)clampd(floor((b.y0-3.)/TILE),0,cache.rows),hi=(int)clampd(ceil((b.y1+3.)/TILE),0,cache.rows);
    TileRect r={.bottom=lo,.top=hi};
    if(a>=c || lo>=hi)return (TileRect){0};
    for(int w=a>>6;w*64<c;w++){
        int x=w*64;
        r.bits[w]=(UINT64_MAX<<(a>x?a-x:0)) & (UINT64_MAX>>(c<x+64?x+64-c:0));
    }
    return r;
}
static inline void include_tiles(TileMask tiles,TileRect r){
    for(int y=r.bottom;y<r.top;y++)
        for(int w=0;w<ROW_WORDS;w++)tiles[y][w]|=r.bits[w];
}
static void mark(Region b){
    if(cache.track)include_tiles(cache.mask,footprint(b));
}
static void mark_all(void){
    mark((Region){0,0,gpu_w,gpu_h});
}
static void locate_balls(void){
    cache.live=0;
    memcpy(cache.objects,gpu_data+32,sizeof cache.objects);
    for(int j=0;j<(int)gpu_data[32];j++){
        float *b=gpu_data+40+4*j;
        if(b[3]<=.00001f)continue;
        Region rect=no_region();
        include_point(&rect,b[0],b[1],b[2],b[3]);
        if(b[3]>=gpu_data[22]*.99998)include_flat(&rect,b[0],.00015,b[2],3.3*gpu_data[22]);
        cache.ball[j]=footprint(rect);
        if(cache.ball[j].top)cache.live|=1u<<j;
    }
}
static void mark_balls(unsigned affected){
    for(unsigned m=cache.live&affected;m;m&=m-1)include_tiles(cache.mask,cache.ball[__builtin_ctz(m)]);
}
static unsigned changed_balls(void){
    const float *a=cache.objects,*b=gpu_data+32;
    if(memcmp(a,b,8*sizeof(float)))return 0x3fffffu;
    unsigned changed=0;
    for(unsigned j=0;j<(unsigned)b[0];j++){
        unsigned k=8+4*j;
        if(memcmp(a+k,b+k,16) || memcmp(a+k+88,b+k+88,16) || memcmp(a+k+176,b+k+176,16)){
            uint32_t previous,now;
            memcpy(&previous,a+k+91,4);memcpy(&now,b+k+91,4);
            changed|=(1u<<j)|((previous|now)&0x3fffffu);
        }
    }
    return changed;
}
static int intersects_mask(const TileMask mask,TileRect r){
    for(int y=r.bottom;y<r.top;y++)
        for(int w=0;w<ROW_WORDS;w++)if(mask[y][w]&r.bits[w])return 1;
    return 0;
}
static void refresh_balls(void){
    // Restore both footprints and both sets of light neighbours. Only
    // these regions need to propagate to all outstanding swap images.
    unsigned affected=0;
    if(memcmp(cache.objects,gpu_data+32,sizeof cache.objects)){
        affected=changed_balls();
        mark_balls(affected);
        locate_balls();
        mark_balls(affected);
        for(int i=0;i<BACKBUFFERS;i++)if(cache.valid&(1u<<i))
            for(int y=0;y<cache.rows;y++)
                for(int w=0;w<ROW_WORDS;w++)cache.shown[i][y][w]|=cache.mask[y][w];
    }
    // Preserve untouched spheres. Transitive closure is necessary when
    // restoring part of a shadow exposes the neighbouring contact patch.
    unsigned keep=cache.live&~affected,before;
    do{
        before=keep;
        for(unsigned m=before;m;m&=m-1){
            unsigned j=__builtin_ctz(m);
            if(intersects_mask(cache.mask,cache.ball[j])){
                include_tiles(cache.mask,cache.ball[j]);
                keep^=1u<<j;
            }
        }
    }while(keep && before!=keep);
    gpu_data[34]=(float)keep;
}
static void backup_tiles(void){
    change(scene_color.r,COLOR_WRITES,COPY_OUT);
    change(scene_depth.r,DEPTH_WRITES,COPY_OUT);
    change(cache.color.r,SAMPLING,COPY_IN);
    change(cache.depth.r,SAMPLING,COPY_IN);
    CMD(CopyResource,cache.color.r,scene_color.r);
    CMD(CopyResource,cache.depth.r,scene_depth.r);
    change(cache.color.r,COPY_IN,SAMPLING);
    change(cache.depth.r,COPY_IN,SAMPLING);
    change(scene_color.r,COPY_OUT,COLOR_WRITES);
    change(scene_depth.r,COPY_OUT,DEPTH_WRITES);
}
// Both targets share the same clip space. Each tile is an even number
// of source samples across, so downsampling never splits an output pixel.
static unsigned tile_spans(const TileMask other){
    unsigned count=0;
    float sx=2.f*TILE/gpu_w,sy=2.f*TILE/gpu_h;
    for(int y=0;y<cache.rows;y++){
        for(int w=0;w<ROW_WORDS;w++){
            uint64_t mask=cache.mask[y][w]|other[y][w];
            while(mask){
                // Enumerate occupied runs only. Clearing a run needs no
                // shift by 64, even at the right edge of a full word.
                int first=__builtin_ctzll(mask);
                uint64_t next=mask+(UINT64_C(1)<<first);
                int end=next?__builtin_ctzll(next):64;
                mask&=next;
                float x0=(64*w+first)*sx-1,x1=(64*w+end)*sx-1;
                RectStamp *last=count?cache.spans+count-1:NULL;
                if(last && last->x0==x0 && last->x1==x1 && last->y1==y*sy-1){
                    last->y1=(y+1)*sy-1;
                    continue;
                }
                cache.spans[count++]=(RectStamp){x0,y*sy-1,x1,(y+1)*sy-1,{0}};
            }
        }
    }
    return count;
}
static void restore_tiles(void){
    unsigned count=tile_spans(cache.mask);
    target(4,0,gpu_w,gpu_h,0);
    // With stationary spheres only chalk writes depth after the snapshot.
    int color_only=cache.baked_bodies && !cache.depth_dirty && coverage==1;
    draw_dynamic(color_only?RESTORE_COLOR:RESTORE,cache.spans,count);
}
// A swap buffer may be several frames old. Restore its own previous footprint
// plus today's. The three-sample margin in mark covers neighbour taps.
// FLIP_DISCARD, resize, lens changes and reprojection invalidate reuse.
// Display-space controls include their regions just before scene resolve.
static void interface_tiles(int reuse);
static void resolve_tiles(int overlay){
    if(!keep_backbuffers || !cache.track || overlay){
        cache.valid=0;
        fullscreen(RESOLVE);
        return;
    }
    if(cache.age==1)cache.valid=0;
    unsigned bit=1u<<back_id;
    if(draw_hud)interface_tiles((cache.valid&bit)!=0);
    if(cache.valid&bit){
        unsigned n=tile_spans(cache.shown[back_id]);
        draw_dynamic(TILE_RESOLVE,cache.spans,n);
    }else{
        fullscreen(RESOLVE);
        cache.valid|=bit;
    }
    memcpy(cache.shown[back_id],cache.mask,cache.rows*sizeof(cache.mask[0]));
}
static void static_scene(void);
static void prepare_tiles(int aiming) {
    int same=cache.enabled && cache.ready && !memcmp(cache.pose,gpu_data,sizeof cache.pose);
    if(!same){
        memcpy(cache.pose,gpu_data,sizeof cache.pose);
        cache.age=0;
    }else if(cache.age<2)cache.age++;
    // During aim the opaque ball pass can precede the shaft shadow. The
    // latter only touches samples whose depth is equal to the bare felt.
    // Contacts remain in their original blend order after the shaft.
    if(cache.age<2)cache.baked_bodies=cache.age==1 && aiming;
    else if(cache.baked_bodies && memcmp(cache.objects,gpu_data+32,sizeof cache.objects)){
        cache.baked_bodies=0;
        cache.age=1;
    }
    cache.track=cache.age>0;
    if(cache.track)memset(cache.shadow,0,cache.rows*sizeof(cache.shadow[0]));
}
static void room_or_cache(void){
    if(cache.age==2){
        // The shaft shadow is the only dynamic primitive behind the balls.
        for(int y=0;y<cache.rows;y++)
            for(int w=0;w<ROW_WORDS;w++)cache.mask[y][w]|=cache.shadow[y][w];
        refresh_balls();
        upload_frame();
        restore_tiles();
        cache.hits++;
    }else {
        upload_frame();
        static_scene();
        if(cache.age==1){
            if(cache.baked_bodies)quads(BALL,(int)gpu_data[32]);
            backup_tiles();
            locate_balls();
        }
        cache.misses++;
    }
    cache.depth_dirty=0;
    if(cache.track)memcpy(cache.mask,cache.shadow,cache.rows*sizeof(cache.mask[0]));
}
#endif
