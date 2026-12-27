#ifndef EMBER_TEXTURES_H
#define EMBER_TEXTURES_H
typedef struct {
    Resource *r;
    DXGI_FORMAT format;
    int w,h,levels,faces,ms;
} Image;
static Image maps[16];
static Resource *temporary[24];
static unsigned temp_count;
static int levels(int w,int h){
    int n=1;
    while(w>1 || h>1){w>>=1;h>>=1;n++;}
    return n;
}
static void read_view(int slot,Image image) {
    D3D12_SHADER_RESOURCE_VIEW_DESC v={.Format=image.format,.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING};
    if(image.ms>1)v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2DMS;
    else if(image.faces==6){
        v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURECUBE;
        v.TextureCube.MipLevels=image.levels;
    }else if(image.faces>1){
        v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2DARRAY;
        v.Texture2DArray.MipLevels=image.levels;
        v.Texture2DArray.ArraySize=image.faces;
    }else{
        v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;
        v.Texture2D.MipLevels=image.levels;
    }
    DEV(CreateShaderResourceView,image.r,&v,descriptor(&textures,slot));
}
static Image create_image(int w,int h,DXGI_FORMAT fmt,int n,int faces,D3D12_RESOURCE_FLAGS flags,State start,int optional) {
    D3D12_RESOURCE_DESC d={.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D,.Width=w,.Height=h,
        .DepthOrArraySize=faces,.MipLevels=n,.Format=fmt,.SampleDesc={1,0},.Flags=flags};
    if(building_scene && coverage>1){
        d.SampleDesc.Count=coverage;
        d.Flags|=fmt==DEPTH?D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL:D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET;
    }
    D3D12_CLEAR_VALUE clear={.Format=fmt};
    const D3D12_CLEAR_VALUE *use=NULL;
    if(fmt==DEPTH){
        d.Format=DXGI_FORMAT_R32_TYPELESS;
        clear.DepthStencil.Depth=1.f;
        if(flags&D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL)use=&clear;
    }else if(fmt==HDR && (flags&D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET)){
        clear.Color[0]=.008f;clear.Color[1]=.004f;clear.Color[2]=.003f;clear.Color[3]=1.;
        use=&clear;
    }
    return (Image){allocate_memory(D3D12_HEAP_TYPE_DEFAULT,&d,start,use,optional),fmt==DEPTH?DXGI_FORMAT_R32_FLOAT:fmt,w,h,n,faces,d.SampleDesc.Count};
}
static Image image_alloc(int w,int h,DXGI_FORMAT fmt,int n,int faces,D3D12_RESOURCE_FLAGS flags,State start){
    return create_image(w,h,fmt,n,faces,flags,start,0);
}
static Image canvas_image(int w,int h,DXGI_FORMAT fmt,int faces,int n) {
    return image_alloc(w,h,fmt,n,faces,D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET,COLOR_WRITES);
}
static void depth_view(int index,Image depth) {
    D3D12_DEPTH_STENCIL_VIEW_DESC view={.Format=DEPTH,.ViewDimension=depth.ms>1?D3D12_DSV_DIMENSION_TEXTURE2DMS:D3D12_DSV_DIMENSION_TEXTURE2D};
    DEV(CreateDepthStencilView,depth.r,&view,descriptor(&dsvs,index));
}
static Image depth_image(int w,int h,int index) {
    Image depth=image_alloc(w,h,DEPTH,1,1,D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL,DEPTH_WRITES);
    depth_view(index,depth);
    return depth;
}
static void write_view(unsigned index,Image im,unsigned face,unsigned mip){
    D3D12_RENDER_TARGET_VIEW_DESC v={.Format=im.format};
    if(im.ms>1)v.ViewDimension=D3D12_RTV_DIMENSION_TEXTURE2DMS;
    else if(im.faces>1) {
        v.ViewDimension=D3D12_RTV_DIMENSION_TEXTURE2DARRAY;
        v.Texture2DArray.FirstArraySlice=face;
        v.Texture2DArray.ArraySize=1;
        v.Texture2DArray.MipSlice=mip;
    }else{
        v.ViewDimension=D3D12_RTV_DIMENSION_TEXTURE2D;
        v.Texture2D.MipSlice=mip;
    }
    DEV(CreateRenderTargetView,im.r,&v,descriptor(&rtvs,index));
}
static void image_pass(Image im,int face,int mip,int z,int clear) {
    unsigned index=rtvs.count++;
    write_view(index,im,face,mip);
    int w=im.w>>mip,h=im.h>>mip;
    target(index,z,w?w:1,h?h:1,clear);
}
static void finish_face(Image im,unsigned face) {
    int pass=im.format==HDR?MIP_HDR:im.format==SRGB?MIP_GAMMA:im.format==R8?MIP_R:MIP_LDR;
    for(int k=0;k<im.levels;k++) {
        if(k){
            D3D12_SHADER_RESOURCE_VIEW_DESC v={.Format=im.format,.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING,
                .ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2DARRAY};
            v.Texture2DArray.MostDetailedMip=k-1;
            v.Texture2DArray.MipLevels=1;
            v.Texture2DArray.FirstArraySlice=face;
            v.Texture2DArray.ArraySize=1;
            unsigned index=textures.count++;
            DEV(CreateShaderResourceView,im.r,&v,descriptor(&textures,index));
            CMD(SetGraphicsRootDescriptorTable,3,sampled(index));
            image_pass(im,face,k,-1,0);
            fullscreen(pass);
        }
        barrier(im.r,COLOR_WRITES,SAMPLING,face*im.levels+k);
    }
}
static Resource *staging(size_t n){
    if(temp_count==COUNT(temporary))fatal("Too many temporary uploads");
    Resource *r=bytes(n,D3D12_HEAP_TYPE_UPLOAD,D3D12_RESOURCE_STATE_GENERIC_READ);
    temporary[temp_count++]=r;
    return r;
}
static void free_staging(void) {
    for(unsigned i=0;i<temp_count;i++)RELEASE(temporary[i]);
    temp_count=0;
}
static void copy_pixels(Image im,Resource *src,unsigned pitch){
    D3D12_TEXTURE_COPY_LOCATION dst={.pResource=im.r,.Type=D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX};
    D3D12_TEXTURE_COPY_LOCATION from={.pResource=src,.Type=D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT};
    from.PlacedFootprint.Footprint=(D3D12_SUBRESOURCE_FOOTPRINT){im.format,im.w,im.h,1,pitch};
    CMD(CopyTextureRegion,&dst,0,0,0,&from,NULL);
}
static void material(int unit,DXGI_FORMAT fmt,const uint8_t *p,int w,int h,int flip,int mip) {
    int n=mip?levels(w,h):1;
    Image im=maps[unit]=canvas_image(w,h,fmt,1,n);
    int stride=fmt==R8?1:4;
    unsigned pitch=ALIGN_SIZE(w*stride,256);
    Resource *src=staging((size_t)pitch*h);
    uint8_t *to=write_only(src);
    for(int i=0;i<h;i++){
        const uint8_t *row=p+(size_t)(flip?h-1-i:i)*w*4;
        uint8_t *dst=to+(size_t)i*pitch;
        if(stride==4)memcpy(dst,row,w*4);
        else for(int j=0;j<w;j++)dst[j]=row[4*j];
    }
    upload_unmap(src);
    barrier(im.r,COLOR_WRITES,COPY_IN,0);
    copy_pixels(im,src,pitch);
    barrier(im.r,COPY_IN,COLOR_WRITES,0);
    finish_face(im,0);
    read_view(unit,im);
}
#include "raster.h"
#include "preload.h"
static uint8_t *picture(const char *key,int *w,int *h) {
    Asset a=asset(key);
    uint8_t *p=take_picture(a,w,h);
    if(!p)fatal("Texture decode: %s",key);
    return p;
}
static void check_rasters(void){
    FILE *file=_wfopen(L"work/native/originals.bin",L"rb");
    if(!file)fatal("Build texture references with CHECK_PACK=1");
    unsigned count=0;
    uint64_t pixels=0;
    uint8_t header[32];
    double original=0.,packed=0.;
    while(fread(header,1,32,file)==32){
        const char *key=(const char *)header;
        unsigned n=word32(header+28);
        if(!memchr(key,0,28)||n>(16u<<20))fatal("Texture reference header");
        uint8_t *png=allocate(n);
        if(fread(png,1,n,file)!=n)fatal("Texture reference length");
        int w,h,x,y;
        double t=now();
        uint8_t *a=decode(wic,png,n,&w,&h);
        original+=now()-t;
        t=now();
        uint8_t *b=picture(key,&x,&y);
        packed+=now()-t;
        if(x!=w||y!=h||memcmp(a,b,(size_t)4*w*h))fatal("Texture mismatch %s",key);
        count++;pixels+=(uint64_t)w*h;
        free(png);free(a);free(b);
    }
    unsigned expected=0;
    for(unsigned j=0;j<COUNT(directory);j++){
        Asset a=directory[j].data;
        if(a.p&&raster_file(a.p,a.n))expected++;
    }
    if(ferror(file)||count!=expected)fatal("Incomplete texture references");
    fclose(file);
    log_line("Textures passed: %u, %llu identical RGBA pixels, PNG %.2f ms EPX %.2f ms",
             count,(unsigned long long)pixels,original*1000.,packed*1000.);
}
static void art(int unit,const char *key,DXGI_FORMAT fmt,int flip,int mip) {
    int w,h;
    uint8_t *p=picture(key,&w,&h);
    material(unit,fmt,p,w,h,flip,mip);
    free(p);
}
static void init_tables(void) {
    Image nil={.w=1,.h=1,.levels=1,.format=RGBA,.faces=1};
    for(int i=0;i<=16;i++){
        nil.faces=i==6?6:1;
        read_view(i,nil);
    }
}
// Each of these grain fields is fetched alone. Generate three independent
// R8 slices in one pass, sharing the same noise and full mip resolution.
static void grain_planes(int dim){
    Image im=maps[2]=canvas_image(dim,dim,R8,3,levels(dim,dim));
    CPU rtv=descriptor(&rtvs,rtvs.count);
    for(int i=0;i<3;i++)write_view(rtvs.count++,im,i,0);
    CMD(OMSetRenderTargets,3,&rtv,TRUE,NULL);
    viewport(dim,dim);
    fullscreen(GRAINS);
    for(int i=0;i<3;i++)finish_face(im,i);
    read_view(2,im);
}
static void surfaces(void) {
    uint32_t *rng=allocate(1024*1024*4),v=4521;
    for(int i=0;i<1024*1024;i++){
        v^=v<<13;v^=v>>17;v^=v<<5;rng[i]=v;
    }
    material(11,RGBA,(uint8_t*)rng,1024,1024,0,0);
    free(rng);
    art(12,"scratches",RGBA,0,0);
    for(int i=1;i<=5;i++){
        int dim=i<3?2048:1024;
        if(i==2){grain_planes(dim);continue;}
        Image im=maps[i]=canvas_image(dim,dim,RGBA,1,levels(dim,dim));
        image_pass(im,0,0,-1,0);
        float layer=(float)i;
        constants(&layer,20,1);
        fullscreen(SURFACES);
        finish_face(im,0);
        read_view(i,im);
    }
    art(7,"indirect",RGBA,1,1);
    art(8,"labels",SRGB,0,1);
    art(9,"artwork",SRGB,0,1);
    art(10,"numbers",R8,0,1);
}
#endif
