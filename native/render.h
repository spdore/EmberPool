#include "gpu.h"
#include "timing.h"
#include "lens.h"
#include "pipeline.h"
#include "textures.h"
#include "models.h"
static Image scene_color,scene_depth;
#include "tiles.h"
#include "play.h"
#include "camera.h"
#include "stick.h"
#include "predict.h"
#include "guides.h"
#include "temporal.h"
static int dirty_resize=0;
static void resize_targets(void) {
    drain();
    free_cache();
    RELEASE(scene_color.r);RELEASE(scene_depth.r);
    backbuffers();
    gpu_w=screen_w*samples;gpu_h=screen_h*samples;
    building_scene=1;
    scene_color=canvas_image(gpu_w,gpu_h,HDR,1,1);
    scene_depth=depth_image(gpu_w,gpu_h,0);
    write_view(4,scene_color,0,0);
    read_view(0,scene_color);
    reset_cache(gpu_w,gpu_h);
    building_scene=0;
    resize_history();
    dirty_resize=0;
    log_line("Output %d x %d, internal %d x %d x%u, HDR format %d + D32F",screen_w,screen_h,gpu_w,gpu_h,coverage,scene_hdr);
}
static void render_init(void) {
    gpu_init();
    load_stage("device");
    check_shading();
    if(coverage>1){
        DXGI_FORMAT types[]={scene_hdr,DEPTH};
        for(int i=0;i<2;i++){
            D3D12_FEATURE_DATA_MULTISAMPLE_QUALITY_LEVELS cap={.Format=types[i],.SampleCount=coverage};
            if(FAILED(DEV(CheckFeatureSupport,D3D12_FEATURE_MULTISAMPLE_QUALITY_LEVELS,&cap,sizeof cap)) || !cap.NumQualityLevels)coverage=1;
        }
        if(coverage==4)samples=1;
    }
    init_tables();
    pipelines_init();
    load_stage("pipelines");
    begin_commands();
    upload_frame();
    geometry_init();
    load_stage("geometry");
    surfaces();
    load_stage("surfaces");
    room_probe();
    load_stage("reflections");
    wait_ticket(submit());
    load_stage("scene_wait");
    read_view(6,maps[6]);
    free_staging();
    if(coverage>1||scene_hdr!=HDR){building_scene=1;pipelines_init();building_scene=0;}
    Image nil={.format=RGBA,.levels=1,.faces=1};
    for(int i=11;i<=12;i++){
        read_view(i,nil);
        RELEASE(maps[i].r);
    }
    log_line("GPU scene initialized, %u texture descriptors",textures.count);
    resize_targets();
    load_stage("targets");
}
static void static_scene(void){
    target(color_target,depth_target,gpu_w,gpu_h,1);
    profile_stamp();
    if(diagnostic_rate>1)shade_rate(1);
    draw(RAILS,&deck->rails);
    profile_stamp();
    draw(BED,&deck->bed);
    profile_stamp();
    draw(FRAME,&deck->frame);
    profile_stamp();
    shade_rate(1);
    lounge(0);
    stamps(STAMP,&deck->shades);
    shade_rate(0);
    profile_stamp();
}
static void plan_layers(void){
    plan_flash();plan_guides();plan_cue();plan_chalk();
}
static void draw_match(void){
    begin_commands();
    cadence_stamp();
    if(history.active)cache.track=0;
    else prepare_tiles(play.phase==AIMING);
    D3D12_RECT shadow=shadow_bounds();
    if(cache.paged && cache.track){
        memcpy(cache.foreground,cache.shadow,cache.rows*sizeof(cache.shadow[0]));
        plan_layers();
        paged_room();
    }else{
        if(history.active){upload_frame();static_scene();cache.misses++;}
        else room_or_cache();
        plan_layers();
    }
    cue_shadow(shadow);
    if(!cache.track||!cache.baked_bodies)quads(BALL,(int)gpu_data[32]);
    quads(CONTACT,(int)gpu_data[32]);
    skill_flash();
    draw_guides();
    cue_body();
    chalk_overlay();
    profile_stamp();
}
static void resolve_screen(int overlay){
    back_id=INV(swap,GetCurrentBackBufferIndex);
    change(back[back_id],D3D12_RESOURCE_STATE_PRESENT,COLOR_WRITES);
    target(back_id,-1,screen_w,screen_h,0);
    float size[]={1.f/screen_w,1.f/screen_h,(float)overlay,0.f};
    constants(size,16,4);
    if(history.active){cache.valid=0;history_output();}
    else{
        change(scene_color.r,COLOR_WRITES,SAMPLING);
        resolve_tiles(overlay);
        change(scene_color.r,SAMPLING,COLOR_WRITES);
    }
    profile_stamp();
}
static void finish_screen(void){
    change(back[back_id],COLOR_WRITES,D3D12_RESOURCE_STATE_PRESENT);
    submit();present();
}
// Two independent checksums of the actual RGB samples. Ignore row padding
// and swap-chain alpha, exactly as in the still-image comparison. Used only
// by the replay verifier, never inside a timed run.
static void inspect_rgb(unsigned frame,const uint8_t *data,unsigned pitch){
    uint64_t a=0,b=1;
    for(int y=0;y<screen_h;y++){
        const uint32_t *row=(const uint32_t *)(data+pitch*y);
        for(int x=0;x<screen_w;x++){
            uint32_t pixel=row[x]&0xffffffu;
            a=(a^pixel)*UINT64_C(1099511628211);
            b=(b+pixel)*UINT64_C(6364136223846793005);
        }
    }
    log_line("rgb %u %016llx %016llx",frame,(unsigned long long)a,(unsigned long long)b);
}
static void read_screen(const wchar_t *name,unsigned frame){
    unsigned pitch=ALIGN_SIZE(screen_w*4,256);
    Resource *st=bytes((size_t)pitch*screen_h,D3D12_HEAP_TYPE_READBACK,COPY_IN);
    change(back[back_id],COLOR_WRITES,COPY_OUT);
    D3D12_TEXTURE_COPY_LOCATION src={.pResource=back[back_id],.Type=D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX};
    D3D12_TEXTURE_COPY_LOCATION dst={.pResource=st,.Type=D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT};
    dst.PlacedFootprint.Footprint=(D3D12_SUBRESOURCE_FOOTPRINT){RGBA,screen_w,screen_h,1,pitch};
    CMD(CopyTextureRegion,&dst,0,0,0,&src,NULL);
    change(back[back_id],COPY_OUT,D3D12_RESOURCE_STATE_PRESENT);
    wait_ticket(submit());
    uint8_t *row=NULL;
    VERIFY(INV(st,Map,0,NULL,(void**)&row));
    uint8_t *bmp=NULL;
    if(name)bmp=allocate((size_t)screen_w*screen_h*4);
    else inspect_rgb(frame,row,pitch);
    if(bmp)for(int y=0;y<screen_h;y++){
        uint8_t *p=row+y*pitch,*q=bmp+(screen_h-1-y)*screen_w*4;
        for(int x=0;x<screen_w;x++,p+=4,q+=4){
            q[0]=p[2];q[1]=p[1];q[2]=p[0];q[3]=255;
        }
    }
    D3D12_RANGE none={0,0};
    INV(st,Unmap,0,&none);
    RELEASE(st);
    if(bmp)save_pixels(name,bmp,screen_w,screen_h);
    free(bmp);
    present();
}
static void capture_screen(const wchar_t *name){read_screen(name,0);}
