#ifndef EMBER_PIPELINE_H
#define EMBER_PIPELINE_H
enum InputKind {EMPTY,MESH,INSTANCED,STAMPS,SOLID,MODEL};
enum ZMode {Z_NONE,Z_ALL,Z_MATCH,Z_FRONT,Z_READ};
#undef OPAQUE
enum Blend {OPAQUE,ALPHA,ADD,LIGHTLESS};
enum Pass {
    MIP_LDR,MIP_GAMMA,MIP_R,MIP_HDR,SURFACES,GRAINS,RESOLVE,TILE_RESOLVE,TEMPORAL,RESTORE,RESTORE_COLOR,
    FLOOR,DEPTH_ONLY,LOUNGE,GLASS,BOTTLE,ART,FIXTURE,FRAME,BED,RAILS,SHAFT,CUE,
    BALL,CONTACT,STAMP,GLOW,PATH,TOP_PATH,PULSE,RUB,DUST,OVERLAY,
    WALL_PLAIN,WALL_WOOD,WALL_LAMP,CAPTURE_PAGE,RESTORE_PAGE,PASS_COUNT
};
static ID3D12PipelineState *pipe[PASS_COUNT];
#include "counters.h"
// All shader code and input layouts are immutable for this batch. A worker
// owns exactly one pipeline slot at a time. No command list crosses a thread.
typedef struct {
    D3D12_GRAPHICS_PIPELINE_STATE_DESC desc;
    enum Pass id;
    const char *label;
    HRESULT result;
} PipelineJob;
typedef struct {
    PipelineJob recipe[PASS_COUNT];
    D3D12_INPUT_ELEMENT_DESC model[6];
    unsigned count;
    LONG next;
} PipelineBatch;
static void make_pipe(PipelineBatch *batch,enum Pass id,const char *vert,const char *frag,int layout,int cull,int zmode,int blend,DXGI_FORMAT format) {
    static const D3D12_INPUT_ELEMENT_DESC mesh[]={
        {"POSITION",0,DXGI_FORMAT_R32G32B32_FLOAT,0,0,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},
        {"NORMAL",0,DXGI_FORMAT_R16G16B16A16_SNORM,0,12,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},
        {"TEXCOORD",0,DXGI_FORMAT_R32G32_FLOAT,0,20,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},
        {"COLOR",0,DXGI_FORMAT_R8G8B8A8_UNORM,0,28,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},
        {"TEXCOORD",1,DXGI_FORMAT_R8G8B8A8_UINT,0,32,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},
        {"TEXCOORD",2,DXGI_FORMAT_R32G32B32A32_FLOAT,1,0,D3D12_INPUT_CLASSIFICATION_PER_INSTANCE_DATA,1},
        {"TEXCOORD",3,DXGI_FORMAT_R32G32B32A32_FLOAT,1,16,D3D12_INPUT_CLASSIFICATION_PER_INSTANCE_DATA,1},
        {"COLOR",1,DXGI_FORMAT_R8G8B8A8_UNORM,1,32,D3D12_INPUT_CLASSIFICATION_PER_INSTANCE_DATA,1},
        {"TEXCOORD",4,DXGI_FORMAT_R8G8B8A8_UINT,1,36,D3D12_INPUT_CLASSIFICATION_PER_INSTANCE_DATA,1}
    };
    static const D3D12_INPUT_ELEMENT_DESC stamps[]={
        {"POSITION",0,DXGI_FORMAT_R32G32B32A32_FLOAT,0,0,D3D12_INPUT_CLASSIFICATION_PER_INSTANCE_DATA,1},
        {"TEXCOORD",0,DXGI_FORMAT_R32G32B32A32_FLOAT,0,16,D3D12_INPUT_CLASSIFICATION_PER_INSTANCE_DATA,1}
    };
    D3D12_GRAPHICS_PIPELINE_STATE_DESC d={0};
    d.pRootSignature=root;
    if(building_scene && coverage>1 && id==RESOLVE)frag=method==1?"ps_quad":method==2?"ps_cross":"ps_ms_resolve";
    if(building_scene && coverage>1 && id==RESTORE)frag="ps_ms_restore";
    if(building_scene && coverage>1 && id==BALL)frag="ps_ms_ball";
    Asset v=asset(vert);
    d.VS=(D3D12_SHADER_BYTECODE){v.p,v.n};
    if(frag){
        Asset f=asset(frag);
        d.PS=(D3D12_SHADER_BYTECODE){f.p,f.n};
    }
    if(layout==STAMPS)d.InputLayout=(D3D12_INPUT_LAYOUT_DESC){stamps,2};
    if(layout==INSTANCED || layout==MESH)d.InputLayout=(D3D12_INPUT_LAYOUT_DESC){mesh,layout==MESH?5:9};
    if(layout==MODEL){
        // Position/normal at stride 20, all material fields per instance.
        memcpy(batch->model,mesh,2*sizeof *mesh);
        memcpy(batch->model+2,mesh+5,4*sizeof *mesh);
        d.InputLayout=(D3D12_INPUT_LAYOUT_DESC){batch->model,6};
    }
    if(layout==SOLID)d.InputLayout=(D3D12_INPUT_LAYOUT_DESC){mesh,2};
    d.RasterizerState=(D3D12_RASTERIZER_DESC){.FillMode=D3D12_FILL_MODE_SOLID,.CullMode=cull?D3D12_CULL_MODE_BACK:D3D12_CULL_MODE_NONE,
        .FrontCounterClockwise=TRUE,.DepthClipEnable=TRUE};
    d.BlendState.RenderTarget[0]=(D3D12_RENDER_TARGET_BLEND_DESC){
        .BlendEnable=(blend==ALPHA||blend==ADD),.SrcBlend=D3D12_BLEND_SRC_ALPHA,
        .DestBlend=blend==ADD?D3D12_BLEND_ONE:D3D12_BLEND_INV_SRC_ALPHA,
        .BlendOp=D3D12_BLEND_OP_ADD,.SrcBlendAlpha=D3D12_BLEND_ONE,.DestBlendAlpha=D3D12_BLEND_ZERO,
        .BlendOpAlpha=D3D12_BLEND_OP_ADD,.LogicOp=D3D12_LOGIC_OP_NOOP,
        .RenderTargetWriteMask=blend==LIGHTLESS?0:D3D12_COLOR_WRITE_ENABLE_ALL};
    d.SampleMask=0xffffffffu;
    d.SampleDesc.Count=building_scene && id>=RESTORE && format==HDR?coverage:1;
    d.RasterizerState.MultisampleEnable=d.SampleDesc.Count>1;
    d.PrimitiveTopologyType=D3D12_PRIMITIVE_TOPOLOGY_TYPE_TRIANGLE;
    d.NumRenderTargets=1;
    d.RTVFormats[0]=format;
    if(id==GRAINS){d.NumRenderTargets=3;d.RTVFormats[1]=d.RTVFormats[2]=R8;}
    if(id==TEMPORAL){d.NumRenderTargets=2;d.RTVFormats[1]=HDR;}
    if(zmode!=Z_NONE) {
        d.DSVFormat=DEPTH;
        if(no_pre && id==LOUNGE)zmode=Z_FRONT;
        d.DepthStencilState.DepthEnable=TRUE;
        d.DepthStencilState.DepthWriteMask=(zmode==Z_FRONT||zmode==Z_ALL)?D3D12_DEPTH_WRITE_MASK_ALL:D3D12_DEPTH_WRITE_MASK_ZERO;
        d.DepthStencilState.DepthFunc=zmode==Z_ALL?D3D12_COMPARISON_FUNC_ALWAYS:zmode==Z_MATCH?D3D12_COMPARISON_FUNC_EQUAL:D3D12_COMPARISON_FUNC_LESS;
    }
    RELEASE(pipe[id]);
    batch->recipe[batch->count++]=(PipelineJob){d,id,frag?frag:vert,E_PENDING};
}
static void build_pipeline(PipelineJob *job){
    job->result=DEV(CreateGraphicsPipelineState,&job->desc,IID_CREATE(ID3D12PipelineState,pipe[job->id]));
}
static DWORD WINAPI build_pipeline_jobs(LPVOID ptr){
    PipelineBatch *batch=ptr;
    for(;;){
        unsigned n=(unsigned)InterlockedIncrement(&batch->next)-1;
        if(n>=batch->count)break;
        build_pipeline(batch->recipe+n);
    }
    return 0;
}
static void finish_pipelines(PipelineBatch *batch){
    SYSTEM_INFO sys;
    GetSystemInfo(&sys);
    int jobs=serial_start?1:sys.dwNumberOfProcessors>=12?6:sys.dwNumberOfProcessors>=8?4:sys.dwNumberOfProcessors>=4?2:1;
    HANDLE threads[5];
    int n=0;
    for(int i=1;i<jobs;i++){
        HANDLE t=CreateThread(NULL,0,build_pipeline_jobs,batch,0,NULL);
        if(t)threads[n++]=t;
    }
    build_pipeline_jobs(batch);
    for(int i=0;i<n;i++){
        if(WaitForSingleObject(threads[i],INFINITE)!=WAIT_OBJECT_0)fatal("Pipeline worker");
        CloseHandle(threads[i]);
    }
    for(unsigned i=0;i<batch->count;i++){
        PipelineJob *job=batch->recipe+i;
        if(n && FAILED(job->result))build_pipeline(job);
        if(FAILED(job->result))fatal("PSO %s error %08lx",job->label,(unsigned long)job->result);
    }
}
static void pipelines_init(void) {
    PipelineBatch batch={0};
    make_pipe(&batch,MIP_LDR,"vs_full","ps_mip",EMPTY,0,Z_NONE,OPAQUE,RGBA);
    make_pipe(&batch,MIP_GAMMA,"vs_full","ps_mip",EMPTY,0,Z_NONE,OPAQUE,SRGB);
    make_pipe(&batch,MIP_R,"vs_full","ps_mip",EMPTY,0,Z_NONE,OPAQUE,R8);
    make_pipe(&batch,MIP_HDR,"vs_full","ps_mip",EMPTY,0,Z_NONE,OPAQUE,HDR);
    make_pipe(&batch,SURFACES,"vs_full","ps_surface",EMPTY,0,Z_NONE,OPAQUE,RGBA);
    make_pipe(&batch,GRAINS,"vs_full","ps_grains",EMPTY,0,Z_NONE,OPAQUE,R8);
    if(temporal)make_pipe(&batch,TEMPORAL,"vs_full","ps_temporal",EMPTY,0,Z_NONE,OPAQUE,RGBA);
    make_pipe(&batch,RESOLVE,"vs_full","ps_resolve",EMPTY,0,Z_NONE,OPAQUE,RGBA);
    if(keep_backbuffers)make_pipe(&batch,TILE_RESOLVE,"vs_tile","ps_resolve_tile",STAMPS,0,Z_NONE,OPAQUE,RGBA);
    make_pipe(&batch,RESTORE,"vs_tile","ps_restore",STAMPS,0,Z_ALL,OPAQUE,HDR);
    if(coverage==1)make_pipe(&batch,RESTORE_COLOR,"vs_tile","ps_restore_color",STAMPS,0,Z_NONE,OPAQUE,HDR);
    if(coverage==1 && !temporal){
        make_pipe(&batch,CAPTURE_PAGE,"vs_page","ps_capture_page",STAMPS,0,Z_ALL,OPAQUE,HDR);
        make_pipe(&batch,RESTORE_PAGE,"vs_page","ps_restore_page",STAMPS,0,Z_ALL,OPAQUE,HDR);
    }
    make_pipe(&batch,FLOOR,"vs_inst","ps_floor",MODEL,1,Z_FRONT,OPAQUE,HDR);
    make_pipe(&batch,DEPTH_ONLY,"vs_depth",NULL,MODEL,1,Z_FRONT,LIGHTLESS,HDR);
    make_pipe(&batch,LOUNGE,"vs_inst","ps_lounge",MODEL,1,Z_MATCH,OPAQUE,HDR);
    if(!no_pre){
        make_pipe(&batch,WALL_PLAIN,"vs_inst","ps_plain",MODEL,1,Z_MATCH,OPAQUE,HDR);
        make_pipe(&batch,WALL_WOOD,"vs_inst","ps_wood",MODEL,1,Z_MATCH,OPAQUE,HDR);
        make_pipe(&batch,WALL_LAMP,"vs_inst","ps_lamp",MODEL,1,Z_MATCH,OPAQUE,HDR);
    }
    make_pipe(&batch,GLASS,"vs_inst","ps_glass",MODEL,1,Z_READ,ALPHA,HDR);
    make_pipe(&batch,BOTTLE,"vs_bottle","ps_bottle",INSTANCED,1,Z_FRONT,OPAQUE,HDR);
    make_pipe(&batch,ART,"vs_fixed","ps_art",MESH,1,Z_READ,ALPHA,HDR);
    make_pipe(&batch,FIXTURE,"vs_fixed","ps_frame",MESH,1,Z_FRONT,OPAQUE,HDR);
    make_pipe(&batch,FRAME,"vs_quarter","ps_frame",SOLID,0,Z_FRONT,OPAQUE,HDR);
    make_pipe(&batch,BED,"vs_quarter","ps_bed",SOLID,0,Z_FRONT,OPAQUE,HDR);
    make_pipe(&batch,RAILS,"vs_quarter","ps_rails",SOLID,0,Z_FRONT,OPAQUE,HDR);
    make_pipe(&batch,SHAFT,"vs_quarter","ps_shaft",SOLID,0,Z_MATCH,ALPHA,HDR);
    make_pipe(&batch,CUE,"vs_cue","ps_cue",SOLID,1,Z_READ,ALPHA,HDR);
    make_pipe(&batch,BALL,"vs_ball","ps_ball",EMPTY,0,Z_FRONT,OPAQUE,HDR);
    make_pipe(&batch,CONTACT,"vs_contact","ps_contact",EMPTY,0,Z_READ,ALPHA,HDR);
    make_pipe(&batch,STAMP,"vs_stamp",temporal?"ps_stamp":"ps_stamp_disc",STAMPS,0,Z_READ,ALPHA,HDR);
    make_pipe(&batch,GLOW,"vs_glow",temporal?"ps_glow":"ps_glow_disc",STAMPS,0,Z_READ,ADD,HDR);
    make_pipe(&batch,PATH,"vs_path","ps_path",STAMPS,0,Z_READ,ALPHA,HDR);
    make_pipe(&batch,TOP_PATH,"vs_path","ps_path",STAMPS,0,Z_NONE,ALPHA,HDR);
    make_pipe(&batch,PULSE,"vs_pulse","ps_pulse",EMPTY,0,Z_READ,ADD,HDR);
    make_pipe(&batch,RUB,"vs_chalk","ps_chalk",MESH,0,Z_FRONT,OPAQUE,HDR);
    make_pipe(&batch,DUST,"vs_dust","ps_dust",EMPTY,0,Z_READ,ALPHA,HDR);
    if(draw_hud)make_pipe(&batch,OVERLAY,"vs_overlay","ps_overlay",STAMPS,0,Z_NONE,ALPHA,RGBA);
    finish_pipelines(&batch);
}
static void set_pass(enum Pass id,int strip){
    if(__builtin_expect(counts.active,0))counters_open(id);
    if(last_pso!=pipe[id]){
        last_pso=pipe[id];CMD(SetPipelineState,last_pso);
    }
    if(last_strip!=strip){
        last_strip=strip;
        CMD(IASetPrimitiveTopology,strip?D3D_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP:D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    }
}
static void viewport(int w,int h){
    D3D12_VIEWPORT v={0,0,(float)w,(float)h,0,1};
    D3D12_RECT scissor={0,0,w,h};
    CMD(RSSetViewports,1,&v);
    CMD(RSSetScissorRects,1,&scissor);
}
static void target(unsigned index,int z,int w,int h,int clear) {
    CPU rt=descriptor(&rtvs,index),depth={0};
    if(z>=0)depth=descriptor(&dsvs,z);
    CMD(OMSetRenderTargets,1,&rt,FALSE,z>=0?&depth:NULL);
    viewport(w,h);
    if(clear){
        static const float color[]={.008f,.004f,.003f,1.f};
        CMD(ClearRenderTargetView,rt,color,0,NULL);
        if(z>=0)CMD(ClearDepthStencilView,depth,D3D12_CLEAR_FLAG_DEPTH,1.f,0,0,NULL);
    }
}
static void fullscreen(enum Pass id){
    set_pass(id,0);CMD(DrawInstanced,3,1,0,0);
    calls++;triangles++;
}
static void quads(enum Pass id,int count){
    if(!count)return;
    set_pass(id,1);CMD(DrawInstanced,4,count,0,0);
    calls++;triangles+=2*count;visible_count+=count;
}
static void draw_dynamic(enum Pass id,const void *p,unsigned count) {
    if(!count)return;
    D3D12_VERTEX_BUFFER_VIEW vb={stream_data(p,32*count,16),32*count,32};
    CMD(IASetVertexBuffers,0,1,&vb);
    quads(id,count);
}
#endif
