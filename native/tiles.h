#ifndef EMBER_TILES_H
#define EMBER_TILES_H
// At a fixed pose restore only the tiles dirtied by the last frame.
// Screen coordinates are bottom-up in clip space. The fragment shader reads
// native D32F and RGBA16F samples at exactly the same integer coordinates.
#define TILE 96
#define MAX_COLS 192
#define MAX_ROWS 144
typedef struct {float x0,y0,x1,y1,pad[4];} RectStamp;
typedef struct {double x0,y0,x1,y1;} Region;
static struct {
    Image color,depth;
    unsigned char mask[MAX_ROWS][MAX_COLS];
    RectStamp spans[MAX_ROWS*((MAX_COLS+1)/2)];
    int w,h,ready,track,cols,rows,age,enabled;
    float pose[24];
    unsigned hits,misses;
} cache;
static void reset_cache(int w,int h){
    RELEASE(cache.color.r);RELEASE(cache.depth.r);
    cache.ready=cache.age=cache.track=0;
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
static Region no_region(void){return (Region){gpu_w,gpu_h,0.,0.};}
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
static void mark(Region b){
    if(!cache.track)return;
    int a=(int)clampd(floor((b.x0-3.)/TILE),0,cache.cols),c=(int)clampd(ceil((b.x1+3.)/TILE),0,cache.cols);
    int lo=(int)clampd(floor((b.y0-3.)/TILE),0,cache.rows),hi=(int)clampd(ceil((b.y1+3.)/TILE),0,cache.rows);
    if(c>a)for(int y=lo;y<hi;y++)memset(cache.mask[y]+a,1,(size_t)(c-a));
}
static void mark_balls(void) {
    if(!cache.track)return;
    for(int j=0;j<(int)gpu_data[32];j++){
        float *b=gpu_data+40+4*j;
        if(b[3]<=.00001f)continue;
        Region rect=no_region();
        include_point(&rect,b[0],b[1],b[2],b[3]);
        if(b[3]>=gpu_data[22]*.99998)include_flat(&rect,b[0],.00015,b[2],3.3*gpu_data[22]);
        mark(rect);
    }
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
static void restore_tiles(void){
    unsigned count=0;
    float sx=2.f*TILE/gpu_w,sy=2.f*TILE/gpu_h;
    for(int y=0;y<cache.rows;y++){
        unsigned char *row=cache.mask[y];
        for(int x=0;x<cache.cols;x++){
            if(!row[x])continue;
            int a=x;
            while(x+1<cache.cols && row[x+1])x++;
            cache.spans[count++]=(RectStamp){a*sx-1,y*sy-1,(x+1)*sx-1,(y+1)*sy-1,{0}};
        }
    }
    target(4,0,gpu_w,gpu_h,0);
    draw_dynamic(RESTORE,cache.spans,count);
}
static void static_scene(void);
static void room_or_cache(void) {
    int same=cache.enabled && cache.ready && !memcmp(cache.pose,gpu_data,sizeof cache.pose);
    if(!same){
        memcpy(cache.pose,gpu_data,sizeof cache.pose);
        cache.age=0;
    }else if(cache.age<2)cache.age++;
    if(cache.age==2){
        restore_tiles();
        cache.hits++;
    }else {
        static_scene();
        if(cache.age==1)backup_tiles();
        cache.misses++;
    }
    cache.track=cache.age>0;
    if(cache.track)memset(cache.mask,0,(size_t)cache.rows*MAX_COLS);
}
#endif
