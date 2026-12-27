#ifndef EMBER_TILES_H
#define EMBER_TILES_H
// At a fixed pose restore only the tiles dirtied by the last frame.
// Screen coordinates are bottom-up in clip space. The fragment shader reads
// native D32F and RGBA16F samples at exactly the same integer coordinates.
#define TILE 64
#include "regions.h"
#include "pages.h"
_Static_assert(TILE==PAGE_EDGE,"Page and damage tiles must match");
typedef struct {double x0,y0,x1,y1;} Region;
typedef struct {uint64_t bits[ROW_WORDS]; int bottom,top;} TileRect;
typedef struct {V3 centre;double r;} ProjectedBall;
static Region sphere_extent(ProjectedBall ball);
enum { CONTACT_BANDS=12 };
typedef struct {
    D3D12_BOX box;
    D3D12_PLACED_SUBRESOURCE_FOOTPRINT at;
} UnderBall;
#define SPILL_CAP (3u<<20)
static struct {
    Image color,depth;
    TileMask mask,shown[BACKBUFFERS],shadow;
    TileMask foreground,required;
    PageMap pages;
    int paged,request_pages;
    unsigned valid,live;
    TileRect ball[22];
    TileRect parts[22][CONTACT_BANDS+1];
    uint8_t part_count[22];
    UnderBall under[22*16];
    unsigned saved,restored;
    Resource *spill;
    unsigned split,spare;
    size_t patch_bytes;
    uint64_t ceiling;
    int skip_underlay;
    float objects[304-32];
    RectStamp spans[MAX_SPANS];
    int w,h,ready,track,cols,rows,age,enabled,baked_bodies,depth_dirty;
    float pose[24];
    unsigned hits,misses;
} cache;
// Query the adapter that actually owns the scene after the required render
// targets exist. Do this only on resize. The snapshot is optional and gets
// no more than one quarter of the process budget, leaving driver headroom.
static int cache_fits(uint64_t samples_needed){
    const uint64_t need=samples_needed*(HDR==DXGI_FORMAT_R11G11B10_FLOAT?8:12);
    if(need>cache.ceiling)return 0;
    IDXGIAdapter3 *adapter=NULL;
    if(SUCCEEDED(INV(factory,EnumAdapterByLuid,render_adapter,IID_CREATE(IDXGIAdapter3,adapter)))){
        DXGI_QUERY_VIDEO_MEMORY_INFO info;
        HRESULT result=INV(adapter,QueryVideoMemoryInfo,0,DXGI_MEMORY_SEGMENT_GROUP_LOCAL,&info);
        RELEASE(adapter);
        if(SUCCEEDED(result) && info.Budget){
            uint64_t free_bytes=info.CurrentUsage<info.Budget?info.Budget-info.CurrentUsage:0;
            log_line("Local budget %llu MiB, available %llu MiB, snapshot %.1f MiB",
                     info.Budget>>20,free_bytes>>20,need/1048576.);
            if(need>info.Budget/4 || need+(128u<<20)>free_bytes)return 0;
            uint64_t spare=free_bytes-need-(128u<<20);
            if(spare>info.Budget/4-need)spare=info.Budget/4-need;
            if(spare>cache.ceiling-need)spare=cache.ceiling-need;
            cache.spare=spare>=SPILL_CAP?SPILL_CAP:(unsigned)spare&~65535u;
            return 1;
        }
    }
    return samples_needed<=18000000;
}
static void free_cache(void){
    RELEASE(cache.spill);
    cache.spare=0;
    RELEASE(cache.color.r);RELEASE(cache.depth.r);
}
static int reserve_pages(uint64_t samples_needed){
    if(temporal || coverage!=1)return 0;
    int edge=(int)ceil(sqrt((double)samples_needed)*.5/TILE);
    if(edge<20)edge+=2; // Edge tiles occupy more of a small window.
    if(edge>PAGE_MAX)edge=PAGE_MAX;
    for(;edge>=8;edge=(3*edge)/4){
        int side=edge*TILE;
        if(!cache_fits((uint64_t)side*side))continue;
        cache.color=create_image(side,side,HDR,1,1,D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET,SAMPLING,1);
        if(cache.color.r)cache.depth=create_image(side,side,DEPTH,1,1,D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL,SAMPLING,1);
        if(!cache.color.r || !cache.depth.r){
            free_cache();
            continue;
        }
        read_view(14,cache.color);read_view(15,cache.depth);
        // The two scene views alias the temporal table only in the
        // non-temporal pipeline, after initialization of the room probe.
        read_view(17,scene_color);read_view(18,scene_depth);
        write_view(8,cache.color,0,0);
        depth_view(3,cache.depth);
        cache.pages.peak=cache.pages.overflow=cache.pages.demand=0;
        page_reset(&cache.pages,edge);
        cache.paged=cache.ready=1;
        log_line("Page atlas %d x %d, %u tiles, %u bytes",side,side,edge*edge,
                 side*side*(HDR==DXGI_FORMAT_R11G11B10_FLOAT?8:12));
        return 1;
    }
    return 0;
}
static void reset_cache(int w,int h){
    cache.ready=cache.age=cache.track=cache.valid=cache.baked_bodies=0;
    cache.paged=0;
    cache.saved=0;
    cache.w=w;cache.h=h;
    cache.cols=(w+TILE-1)/TILE;
    cache.rows=(h+TILE-1)/TILE;
    uint64_t pixels=(uint64_t)w*h*coverage;
    int possible=cache.enabled && pixels<=36000000 && cache.cols<=MAX_COLS && cache.rows<=MAX_ROWS;
    if(possible && !cache.request_pages && cache_fits(pixels)){
        cache.color=create_image(w,h,HDR,1,1,D3D12_RESOURCE_FLAG_NONE,SAMPLING,1);
        if(cache.color.r)cache.depth=create_image(w,h,DEPTH,1,1,D3D12_RESOURCE_FLAG_NONE,SAMPLING,1);
        if(cache.color.r && cache.depth.r){
            read_view(14,cache.color);
            read_view(15,cache.depth);
            cache.ready=1;
            return;
        }
        free_cache();
    }
    if(possible && reserve_pages(pixels))return;
    // Drop obsolete descriptors after a resize to an uncached mode.
    read_view(14,(Image){.format=HDR,.levels=1,.ms=coverage});
    read_view(15,(Image){.format=DXGI_FORMAT_R32_FLOAT,.levels=1,.ms=coverage});
    if(cache.enabled)log_line("Snapshot unavailable, drawing complete frames");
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
    if(cache.track)include_tiles(cache.paged?cache.foreground:cache.mask,footprint(b));
}
static void mark_all(void){
    mark((Region){0,0,gpu_w,gpu_h});
}
// A nearby ball can occupy a small part of the bounding box of the
// combined ball and contact. Work in vertical slices of the horizontal
// contact disc. In camera coordinates x is independent of slice depth;
// the vertical slope is monotone between its two endpoints. The contact
// shader's last nonzero point is at sqrt(10.8) radii, inside 3.3.
static void split_contact(unsigned j,const float *p,Region box){
    cache.part_count[j]=0;
    if(!cache.ball[j].top || p[3]<gpu_data[22]*.99998 ||
       (box.x1-box.x0)*(box.y1-box.y0)<64.*TILE*TILE || fabs(lens.right.y)>1.e-8)return;
    double r=3.3*gpu_data[22]+.00001;
    V3 a=sub3(v3(p[0],p[1],p[2]),lens.eye);
    V3 b=sub3(v3(p[0],.00015,p[2]),lens.eye);
    V3 c={dot3(lens.right,a),dot3(lens.up,a),dot3(lens.forward,a)};
    double x=dot3(lens.right,b),y=dot3(lens.up,b),z=lens.ortho?1.:dot3(lens.forward,b);
    double sn=-lens.forward.y,cs=lens.ortho?0.:lens.up.y;
    if(z-r<.024 || cs<0.)return;
    TileRect *parts=cache.parts[j];
    parts[0]=footprint(sphere_extent((ProjectedBall){c,p[3]}));
    unsigned count=1;
    for(int i=0;i<CONTACT_BANDS;i++){
        double u=r*(2.*i/CONTACT_BANDS-1.),v=r*(2.*(i+1)/CONTACT_BANDS-1.);
        double d=clampd(0.,u,v),w=sqrt(fmax(0.,r*r-d*d));
        double near_d=1./(z+u*cs),far_d=1./(z+v*cs);
        double lo=.5*gpu_w*(1.+lens.sx*(x-w)*(x<w?near_d:far_d));
        double hi=.5*gpu_w*(1.+lens.sx*(x+w)*(x> -w?near_d:far_d));
        double bot=.5*gpu_h*(1.+lens.shift+lens.sy*(y+u*sn)*near_d);
        double top=.5*gpu_h*(1.+lens.shift+lens.sy*(y+v*sn)*far_d);
        TileRect part=footprint((Region){lo,fmin(bot,top),hi,fmax(bot,top)});
        if(!part.top)continue;
        if(!memcmp(part.bits,parts[count-1].bits,sizeof part.bits) && part.bottom<=parts[count-1].top
            && part.bottom>=parts[count-1].bottom){
            if(part.top>parts[count-1].top)parts[count-1].top=part.top;
        }else parts[count++]=part;
    }
    cache.part_count[j]=(uint8_t)count;
}
static void include_ball(TileMask tiles,unsigned j){
    if(!cache.part_count[j])include_tiles(tiles,cache.ball[j]);
    else for(int i=0;i<cache.part_count[j];i++)include_tiles(tiles,cache.parts[j][i]);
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
        split_contact(j,b,rect);
        if(cache.ball[j].top)cache.live|=1u<<j;
    }
}
static void mark_balls(unsigned affected){
    for(unsigned m=cache.live&affected;m;m&=m-1)include_ball(cache.mask,__builtin_ctz(m));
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
static int touches_ball(unsigned j){
    if(!intersects_mask(cache.mask,cache.ball[j]))return 0;
    if(!cache.part_count[j])return 1;
    for(int i=0;i<cache.part_count[j];i++)if(intersects_mask(cache.mask,cache.parts[j][i]))return 1;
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
            if(touches_ball(j)){
                include_ball(cache.mask,j);
                keep^=1u<<j;
            }
        }
    }while(keep && before!=keep);
    gpu_data[34]=(float)keep;
}
// Keep an exact copy of the bare pixels hidden by the balls in the unused
// tail of the geometry buffer. Only a close-up that exhausts the tail
// can request extra storage, subject to the same local-memory budget.
// Depth is always copied as a whole surface, before rasterizing the balls.
static Region sphere_extent(ProjectedBall ball){
    const V3 c=ball.centre;
    const double r=ball.r;
    double x=c.x,y=c.y,rx=r,ry=r;
    if(!lens.ortho){
        const double k=c.z*c.z-r*r;
        if(k<.00001 || c.z<=r)return (Region){0,0,gpu_w,gpu_h};
        x=c.x*c.z/k;y=c.y*c.z/k;
        rx=r*sqrt(c.x*c.x+k)/k;
        ry=r*sqrt(c.y*c.y+k)/k;
    }
    return (Region){.5*gpu_w*(1.+lens.sx*(x-rx)),.5*gpu_h*(1.+lens.shift+lens.sy*(y-ry)),
                    .5*gpu_w*(1.+lens.sx*(x+rx)),.5*gpu_h*(1.+lens.shift+lens.sy*(y+ry))};
}
// Projected sphere silhouette in a horizontal band. At screen slope t,
// the quadratic ray test bounds x by a linear centre plus/minus sqrt(Q).
// Bound the two terms independently, including the apex of the parabola.
// Only needed for a close-up that cannot fit a single box per ball.
static Region clip_sphere_band(ProjectedBall ball,Region b,int y0,int y1){
    V3 c=ball.centre;
    double r=ball.r;
    double lo=(1.-2.*(y1+3.)/gpu_h-lens.shift)/lens.sy;
    double hi=(1.-2.*(y0-3.)/gpu_h-lens.shift)/lens.sy;
    double a=c.x,d=c.x,radius=r;
    if(lens.ortho){
        double q=c.y-clampd(c.y,lo,hi);
        radius=sqrt(fmax(0.,r*r-q*q));
    }else{
        double z2=c.z*c.z-r*r,k=c.y*c.y+z2;
        if(z2<.00001 || c.z<=r)return b;
        double t=clampd(c.y*c.z/z2,lo,hi);
        double m=c.y*t+c.z;
        radius=sqrt(fmax(0.,(k+c.x*c.x)*(m*m-k*(1.+t*t))))/k;
        a=c.x*(c.y*lo+c.z)/k;
        d=c.x*(c.y*hi+c.z)/k;
    }
    b.x0=fmax(b.x0,.5*gpu_w*(1.+lens.sx*(fmin(a,d)-radius)));
    b.x1=fmin(b.x1,.5*gpu_w*(1.+lens.sx*(fmax(a,d)+radius)));
    return b;
}
static unsigned pack_underlay(int bands){
    size_t offset=static_len;
    unsigned count=0;
    for(unsigned mask=cache.live;mask;mask&=mask-1){
        const float *p=gpu_data+40+4*__builtin_ctz(mask);
        V3 v=sub3(v3(p[0],p[1],p[2]),lens.eye);
        ProjectedBall ball={{dot3(v,lens.right),dot3(v,lens.up),dot3(v,lens.forward)},p[3]};
        Region b=sphere_extent(ball);
        UINT top=(UINT)clampd(floor(gpu_h-b.y1-3.),0,gpu_h),bottom=(UINT)clampd(ceil(gpu_h-b.y0+3.),0,gpu_h);
        if(top>=bottom || b.x1< -3. || b.x0>gpu_w+3.)continue;
        UINT rows=bands && bottom-top>=160?16:1;
        for(UINT j=0;j<rows;j++){
            UINT y0=top+(bottom-top)*j/rows,y1=top+(bottom-top)*(j+1)/rows;
            Region box=rows>1?clip_sphere_band(ball,b,y0,y1):b;
            UINT x0=(UINT)clampd(floor(box.x0-3.),0,gpu_w),x1=(UINT)clampd(ceil(box.x1+3.),0,gpu_w);
            if(x0>=x1)continue;
            offset=ALIGN_SIZE(offset,D3D12_TEXTURE_DATA_PLACEMENT_ALIGNMENT);
            UINT pitch=ALIGN_SIZE((x1-x0)*8,D3D12_TEXTURE_DATA_PITCH_ALIGNMENT);
            cache.under[count++]=(UnderBall){{x0,y0,0,x1,y1,1},{offset,{scene_color.format,x1-x0,y1-y0,1,pitch}}};
            offset+=(size_t)pitch*(y1-y0);
        }
    }
    cache.patch_bytes=offset-static_len;
    cache.split=count;
    if(offset<=static_size)return count;
    if(!bands || !cache.spare || offset>static_size+cache.spare)return 0;
    // Each footprint belongs to exactly one resource. Rebase the first
    // straddling band and all subsequent copies onto a 512-byte boundary.
    for(unsigned i=0;i<count;i++){
        const D3D12_PLACED_SUBRESOURCE_FOOTPRINT *p=&cache.under[i].at;
        if(p->Offset+(size_t)p->Footprint.RowPitch*p->Footprint.Height<=static_size)continue;
        const size_t base=p->Offset;
        if(offset-base>cache.spare)return 0;
        if(!cache.spill){
            D3D12_RESOURCE_DESC d={.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER,.Width=cache.spare,
                .Height=1,.DepthOrArraySize=1,.MipLevels=1,.SampleDesc={1,0},.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR};
            cache.spill=allocate_memory(D3D12_HEAP_TYPE_DEFAULT,&d,MESH_READ,NULL,1);
            if(!cache.spill){cache.spare=0;return 0;}
        }
        cache.split=i;
        for(;i<count;i++)cache.under[i].at.Offset-=base;
        return count;
    }
    return 0;
}
static unsigned plan_underlay(void){
    cache.patch_bytes=0;
    if(!cache.baked_bodies || coverage!=1 || cache.skip_underlay)return 0;
    unsigned count=pack_underlay(0);
    return count || !cache.patch_bytes?count:pack_underlay(1);
}
static void transfer_underlay(int save){
    State state=save?COPY_IN:COPY_OUT;
    if(cache.split)change(static_geom,MESH_READ,state);
    if(cache.saved>cache.split)change(cache.spill,MESH_READ,state);
    D3D12_TEXTURE_COPY_LOCATION image={.pResource=save?scene_color.r:cache.color.r,.Type=D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX};
    D3D12_TEXTURE_COPY_LOCATION patch={.pResource=static_geom,.Type=D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT};
    for(unsigned i=0;i<cache.saved;i++){
        const UnderBall *q=cache.under+i;
        if(i==cache.split)patch.pResource=cache.spill;
        patch.PlacedFootprint=q->at;
        if(save)CMD(CopyTextureRegion,&patch,0,0,0,&image,&q->box);
        else CMD(CopyTextureRegion,&image,q->box.left,q->box.top,0,&patch,NULL);
    }
    if(cache.saved>cache.split)change(cache.spill,state,MESH_READ);
    if(cache.split)change(static_geom,state,MESH_READ);
}
static void backup_tiles(void){
    locate_balls();
    cache.saved=plan_underlay();
    if(!cache.saved && cache.baked_bodies)quads(BALL,(int)gpu_data[32]);
    change(scene_color.r,COLOR_WRITES,COPY_OUT);
    change(scene_depth.r,DEPTH_WRITES,COPY_OUT);
    change(cache.depth.r,SAMPLING,COPY_IN);
    CMD(CopyResource,cache.depth.r,scene_depth.r);
    change(cache.depth.r,COPY_IN,SAMPLING);
    change(scene_depth.r,COPY_OUT,DEPTH_WRITES);
    if(cache.saved){
        transfer_underlay(1);
        change(scene_color.r,COPY_OUT,COLOR_WRITES);
        quads(BALL,(int)gpu_data[32]);
        change(scene_color.r,COLOR_WRITES,COPY_OUT);
    }
    change(cache.color.r,SAMPLING,COPY_IN);
    CMD(CopyResource,cache.color.r,scene_color.r);
    change(cache.color.r,COPY_IN,SAMPLING);
    change(scene_color.r,COPY_OUT,COLOR_WRITES);
}
// Both targets share the same clip space. Each tile is an even number
// of source samples across, so downsampling never splits an output pixel.
static unsigned tile_spans(const TileMask other){
    return merge_regions(cache.spans,cache.mask,other,cache.rows,cache.cols,2.f*TILE/gpu_w,2.f*TILE/gpu_h);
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
    if(cache.age<2)cache.baked_bodies=cache.age==1 && aiming && !cache.paged;
    else if(cache.baked_bodies && memcmp(cache.objects,gpu_data+32,sizeof cache.objects)){
        cache.baked_bodies=0;
        if(cache.saved){
            change(cache.color.r,SAMPLING,COPY_IN);
            transfer_underlay(0);
            change(cache.color.r,COPY_IN,SAMPLING);
            mark_balls(cache.live);
            cache.restored++;
            cache.saved=0;
        }else cache.age=1; // Extreme close-up or diagnostic MSAA.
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
        // Chalk clears just the close-up. Restore only the intersecting
        // spheres using the bare-table depth and the mask in state.z.
        if(cache.baked_bodies && cache.saved && cache.depth_dirty)
            quads(BALL,(int)gpu_data[32]);
        cache.hits++;
    }else {
        upload_frame();
        static_scene();
        if(cache.age==1)backup_tiles();
        cache.misses++;
    }
    cache.depth_dirty=0;
    if(cache.track)memcpy(cache.mask,cache.shadow,cache.rows*sizeof(cache.mask[0]));
}
static void save_pages(unsigned count){
    if(!count)return;
    change(scene_color.r,COLOR_WRITES,SAMPLING);
    change(scene_depth.r,DEPTH_WRITES,SAMPLING);
    change(cache.color.r,SAMPLING,COLOR_WRITES);
    change(cache.depth.r,SAMPLING,DEPTH_WRITES);
    target(8,3,cache.color.w,cache.color.h,0);
    CMD(SetGraphicsRootDescriptorTable,3,sampled(17));
    draw_dynamic(CAPTURE_PAGE,cache.spans,count);
    CMD(SetGraphicsRootDescriptorTable,3,sampled(16));
    change(cache.color.r,COLOR_WRITES,SAMPLING);
    change(cache.depth.r,DEPTH_WRITES,SAMPLING);
    change(scene_color.r,SAMPLING,COLOR_WRITES);
    change(scene_depth.r,SAMPLING,DEPTH_WRITES);
    target(4,0,gpu_w,gpu_h,0);
}
// Only the bare surface under the foreground and live balls needs an
// immutable copy. Unchanged balls can stay on the main surface. Repaint
// any contact that overlaps a restored tile, including its neighbours.
static void paged_room(void){
    size_t bytes=cache.rows*sizeof(cache.mask[0]);
    if(cache.age==2){
        for(int y=0;y<cache.rows;y++)for(int k=0;k<ROW_WORDS;k++)
            cache.mask[y][k]|=cache.shadow[y][k];
        refresh_balls();
        upload_frame();
        target(4,0,gpu_w,gpu_h,0);
        int n=page_batch(&cache.pages,cache.mask,cache.spans,gpu_w,gpu_h,0);
        draw_dynamic(RESTORE_PAGE,cache.spans,n);
        cache.hits++;
    }else{
        page_reset(&cache.pages,cache.pages.edge);
        upload_frame();
        static_scene();
        locate_balls();
        cache.misses++;
    }
    // All retired locations have been cleaned above. A newly requested
    // location could not have been covered by the preceding frame.
    memcpy(cache.required,cache.foreground,bytes);
    for(unsigned m=cache.live;m;m&=m-1)
        include_ball(cache.required,__builtin_ctz(m));
    int copies=page_batch(&cache.pages,cache.required,cache.spans,gpu_w,gpu_h,1);
    if(copies<0){
        // This frame is valid, but the next one must rebuild the room.
        cache.age=cache.track=cache.valid=0;
        return;
    }
    save_pages(copies);
    memcpy(cache.mask,cache.foreground,bytes);
}
#endif
