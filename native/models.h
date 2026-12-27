#ifndef EMBER_MODELS_H
#define EMBER_MODELS_H
typedef struct {
    D3D12_VERTEX_BUFFER_VIEW vb[2];
    D3D12_INDEX_BUFFER_VIEW ib;
    const uint8_t *items;
    const Bounds8 *bounds;
    int count,all,active;
    uint16_t first,end;
} Mesh;
typedef struct {Mesh bed,rails,frame,signs,shades;} TableMesh;
static struct {
    Mesh shell[SHELL_COUNT],glass[GLASS_COUNT],boards,paper,bottles,overhead,shades,glow,cue,chalk,tip;
    TableMesh table[2];
} geometry;
static TableMesh *deck;
static _Alignas(64) Bounds8 bounds_pool[320];
// There cannot be more material runs than compacted instances.
typedef struct {uint16_t end,pass;} SurfaceRun;
static SurfaceRun runs[8*COUNT(bounds_pool)];
static unsigned run_count;
static size_t pool_cursor,static_len;
static const size_t static_size=4u<<20;
#define MESH_READ (D3D12_RESOURCE_STATE_INDEX_BUFFER|D3D12_RESOURCE_STATE_VERTEX_AND_CONSTANT_BUFFER)
static uint8_t *static_writer;
static Resource *static_geom;
static uint64_t first_address;
static uint64_t put_static(const void *p,size_t bytes_n) {
    size_t offset=ALIGN_SIZE(static_len,16);
    static_len=offset+bytes_n;
    if(static_len>static_size)fatal("Geometry budget exceeded");
    memcpy(static_writer+offset,p,bytes_n);
    return first_address+offset;
}
static Mesh load_mesh(const char *name){
    Mesh m={0};
    Asset a=asset(name);
    uint32_t h[4];
    if(a.n<16)fatal("Missing geometry %s",name);
    memcpy(h,a.p,16);
    if(h[0]>65535 || h[1]>1000000 || h[3]>1024)fatal("Invalid geometry %s",name);
    unsigned stride=h[2]>>16;
    if(!stride)stride=36;
    if(stride!=20 && stride!=28 && stride!=36)fatal("Invalid stride %s",name);
    const uint8_t *vertices=a.p+16,*indices=vertices+h[0]*stride;
    const uint8_t *records=indices+ALIGN_SIZE(2*h[1],4);
    const size_t blocks=(h[3]+7)/8;
    if(records+h[3]*40+blocks*96!=a.p+a.n || pool_cursor+blocks>COUNT(bounds_pool))fatal("Geometry length %s",name);
    m.count=h[1];m.all=h[3]?h[3]:h[2]&65535u;m.active=m.all;
    m.vb[0]=(D3D12_VERTEX_BUFFER_VIEW){put_static(vertices,h[0]*stride),h[0]*stride,stride};
    m.ib=(D3D12_INDEX_BUFFER_VIEW){put_static(indices,2*h[1]),2*h[1],DXGI_FORMAT_R16_UINT};
    if(h[3]){
        m.items=records;
        m.bounds=bounds_pool+pool_cursor;
        for(size_t i=0;i<blocks;i++){
            int16_t q[48];float row[48];
            memcpy(q,records+h[3]*40+i*sizeof q,sizeof q);
            for(int j=0;j<48;j++)row[j]=q[j]*(1.f/2048.f);
            memcpy(bounds_pool+pool_cursor+i,row,sizeof row);
        }
        pool_cursor+=blocks;
    }
    return m;
}
static Mesh stamp(const char *key){
    Mesh m={0};
    Asset a=asset(key);
    m.vb[0]=(D3D12_VERTEX_BUFFER_VIEW){put_static(a.p,a.n),a.n,32};
    m.active=m.all=(int)(a.n/32);
    return m;
}
static void geometry_init(void) {
    static_geom=bytes(static_size,D3D12_HEAP_TYPE_DEFAULT,COPY_IN);
    Resource *upload=staging(static_size);
    static_writer=write_only(upload);
    first_address=INV(static_geom,GetGPUVirtualAddress);
    // The first 2 KiB of the static allocation are already CBV-aligned.
    struct {float color[4];uint32_t params[4];} palette[64]={0};
    Asset finishes=asset("finishes");
    if(!finishes.n || finishes.n%8 || finishes.n>8*COUNT(palette))fatal("Finish table");
    for(unsigned i=0;i<finishes.n/8;i++)for(int j=0;j<4;j++){
        // Divide once here. Multiplying by a rounded 1/255 changes the
        // incoming UNORM8 value in the low bits on the reference GPU.
        palette[i].color[j]=finishes.p[i*8+j]/255.f;
        palette[i].params[j]=finishes.p[i*8+4+j];
    }
    finish_address=put_static(palette,sizeof palette);
    char key[24];
    for(int i=0;i<SHELL_COUNT;i++){
        snprintf(key,sizeof key,"shell%d",i);
        geometry.shell[i]=load_mesh(key);
    }
    for(int i=0;i<GLASS_COUNT;i++){
        snprintf(key,sizeof key,"glass%d",i);
        geometry.glass[i]=load_mesh(key);
    }
    geometry.boards=load_mesh("boards");
    geometry.paper=load_mesh("paper");
    geometry.bottles=load_mesh("bottles");
    geometry.overhead=load_mesh("overhead");
    geometry.shades=stamp("roomShades");
    geometry.glow=stamp("glow");
    geometry.cue=load_mesh("cue");
    geometry.chalk=load_mesh("block");
    geometry.tip=load_mesh("tip");
    for(int sn=0;sn<2;sn++){
        TableMesh *d=geometry.table+sn;
        d->bed=load_mesh(sn?"bed1":"bed0");
        d->rails=load_mesh(sn?"rails1":"rails0");
        d->frame=load_mesh(sn?"frame1":"frame0");
        d->signs=load_mesh(sn?"signs1":"signs0");
        d->shades=stamp(sn?"deckShades1":"deckShades0");
    }
    upload_unmap(upload);
    static_writer=NULL;
    CMD(CopyBufferRegion,static_geom,0,upload,0,static_len);
    change(static_geom,COPY_IN,MESH_READ);
    log_line("Static VB+IB %zu, instance bounds %zu, bottles %d x %d triangles",static_len,
      pool_cursor*sizeof(Bounds8),geometry.bottles.all,geometry.bottles.count/3);
}
static int use_frustum=1;
// A depth tie is resolved by draw order. Never sort by material. Route
// contiguous runs to a smaller shader and merge short or mixed runs into
// the general path. All passes use the same compacted instance buffer.
static void split_surfaces(Mesh *m,const uint8_t *kinds){
    m->first=run_count;
    for(int i=0;i<m->active;){
        int k=kinds[i],end=i+1;
        while(end<m->active && kinds[end]==k)end++;
        enum Pass pass=LOUNGE;
        if(end-i>=2 || m->active==1){
            if(k==0)pass=WALL_PLAIN;
            if(k==1)pass=WALL_WOOD;
            if(k==7)pass=WALL_LAMP;
        }
        if(run_count>m->first && runs[run_count-1].pass==pass)runs[run_count-1].end=end;
        else runs[run_count++]=(SurfaceRun){end,pass};
        i=end;
    }
    m->end=run_count;
}
static void visible(Mesh *m,uint8_t *kinds) {
    if(!m->items)return;
    uint8_t mask[128];
    if(use_frustum)kernel.cull(m->bounds,planes,mask,(m->all+7)/8);
    else memset(mask,255,sizeof mask);
    // Compact directly into write-combined memory. Never read this heap.
    size_t offset=ALIGN_SIZE(page->cursor,16);
    if(offset+40*m->all>DYNAMIC_SIZE)fatal("Instance ring full");
    uint8_t *dst=page->bytes+offset;
    int n=0;
    for(int i=0;i<m->all;i+=8){
        unsigned live=mask[i>>3];
        if(i+8>m->all)live&=(1u<<(m->all-i))-1;
        while(live){
            int j=i+__builtin_ctz(live);
            if(kinds)kinds[n]=m->items[40*j+36];
            memcpy(dst+n*40,m->items+40*j,40);
            live&=live-1;
            n++;
        }
    }
    m->active=n;
    if(kinds)split_surfaces(m,kinds);
    m->vb[1]=(D3D12_VERTEX_BUFFER_VIEW){page->address+offset,40*n,40};
    page->cursor=offset+n*40;
    uploaded_bytes+=n*40;
}
static void draw(enum Pass id,const Mesh *m) {
    if(!m->active)return;
    set_pass(id,0);
    CMD(IASetVertexBuffers,0,m->items?2:1,m->vb);
    CMD(IASetIndexBuffer,&m->ib);
    CMD(DrawIndexedInstanced,m->count,m->active,0,0,0);
    calls++;triangles+=(m->count/3)*m->active;visible_count+=m->active;
}
static void draw_surfaces(const Mesh *m){
    if(!m->active)return;
    CMD(IASetVertexBuffers,0,2,m->vb);
    CMD(IASetIndexBuffer,&m->ib);
    unsigned first=0;
    for(unsigned j=m->first;j<m->end;j++){
        const SurfaceRun r=runs[j];
        set_pass((enum Pass)r.pass,0);
        CMD(DrawIndexedInstanced,m->count,r.end-first,0,0,first);
        first=r.end;
    }
    calls+=m->end-m->first;triangles+=(m->count/3)*m->active;visible_count+=m->active;
}
static void stamps(enum Pass id,const Mesh *g) {
    CMD(IASetVertexBuffers,0,1,g->vb);quads(id,g->active);
}
static void lounge(int capture){
    if(capture)draw(FIXTURE,&geometry.overhead);
    uint8_t kinds[1024];
    int split=!capture&&!no_pre;
    run_count=0;
    for(int i=0;i<SHELL_COUNT;i++){
        visible(geometry.shell+i,split?kinds:NULL);
        if(!no_pre)draw(DEPTH_ONLY,geometry.shell+i);
    }
    profile_stamp();
    visible(&geometry.boards,NULL);
    draw(FLOOR,&geometry.boards);
    profile_stamp();
    visible(&geometry.bottles,NULL);
    draw(BOTTLE,&geometry.bottles);
    profile_stamp();
    for(int i=0;i<SHELL_COUNT;i++){
        if(split)draw_surfaces(geometry.shell+i);
        else draw(LOUNGE,geometry.shell+i);
        if(detailed)profile_stamp();
    }
    profile_stamp();
    draw(ART,&geometry.paper);
    if(!capture)draw(ART,&deck->signs);
    if(detailed)profile_stamp();
    for(int i=0;i<GLASS_COUNT;i++){
        visible(geometry.glass+i,NULL);
        draw(GLASS,geometry.glass+i);
        if(detailed)profile_stamp();
    }
    stamps(STAMP,&geometry.shades);
    if(detailed)profile_stamp();
    stamps(GLOW,&geometry.glow);
    if(detailed)profile_stamp();
}
static void room_probe(void){
    const int n=1024;
    Image cube=maps[6]=canvas_image(n,n,HDR,6,11);
    Image depth=depth_image(n,n,2);
    temporary[temp_count++]=depth.r;
    const V3 axis[]={{1,0,0},{-1,0,0},{0,-1,0},{0,1,0},{0,0,1},{0,0,-1}};
    gpu_data[35]=1;
    for(int i=0;i<6;i++) {
        V3 front=axis[i];
        V3 top=front.y?v3(0,0,front.y):v3(0,-1,0);
        projection(v3(0,.065,0),front,top,1.,1.,0,0.);
        upload_frame();
        image_pass(cube,i,0,2,1);
        lounge(1);
        finish_face(cube,i);
    }
    gpu_data[35]=0;
}
#endif
