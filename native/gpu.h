#ifndef EMBER_GPU_H
#define EMBER_GPU_H
#include "catalog.h"
#include "kernel.h"
#include <d3d12.h>
#include <dxgi1_6.h>

#define COUNT(x) (sizeof(x)/sizeof((x)[0]))
#define TAU 6.28318530717958647692
#define PI 3.14159265358979323846

#include "archive.h"

#define VERIFY(expression) do { HRESULT hr_=(expression); if(FAILED(hr_))fatal("%s:%d: HRESULT 0x%08lx",__FILE__,__LINE__,(unsigned long)hr_); } while(0)
#define INV(obj,fn,...) (obj)->lpVtbl->fn(obj, ##__VA_ARGS__)
#define DEV(fn,...) device->lpVtbl->fn(device,##__VA_ARGS__)
#define CMD(fn,...) cmd->lpVtbl->fn(cmd,##__VA_ARGS__)
#define RELEASE(obj) do{if(obj){INV(obj,Release);obj=NULL;}}while(0)
#define IID_CREATE(type,obj) &IID_##type,(void**)&(obj)
#define R8 DXGI_FORMAT_R8_UNORM
#define RGBA DXGI_FORMAT_R8G8B8A8_UNORM
#define SRGB DXGI_FORMAT_R8G8B8A8_UNORM_SRGB
static DXGI_FORMAT scene_hdr=DXGI_FORMAT_R16G16B16A16_FLOAT;
#define HDR (building_scene?scene_hdr:DXGI_FORMAT_R16G16B16A16_FLOAT)
#define DEPTH DXGI_FORMAT_D32_FLOAT
#define SAMPLING D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE
#define COLOR_WRITES D3D12_RESOURCE_STATE_RENDER_TARGET
#define DEPTH_WRITES D3D12_RESOURCE_STATE_DEPTH_WRITE
#define COPY_IN D3D12_RESOURCE_STATE_COPY_DEST
#define COPY_OUT D3D12_RESOURCE_STATE_COPY_SOURCE
#define ALL_SUB D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES
#define BACKBUFFERS 3
#define IN_FLIGHT 2
#define DYNAMIC_SIZE (2u<<20)
#define ALIGN_SIZE(n,align) (((n)+(align)-1)&~((align)-1))
#define SRVS 512
#define RTVS 512

typedef ID3D12Resource Resource;
typedef D3D12_CPU_DESCRIPTOR_HANDLE CPU;
typedef D3D12_GPU_DESCRIPTOR_HANDLE GPU;
typedef D3D12_RESOURCE_STATES State;
typedef struct {
    ID3D12DescriptorHeap *heap;
    CPU cpu;
    GPU gpu;
    unsigned stride,count,capacity;
} Descriptors;
typedef struct {
    ID3D12CommandAllocator *alloc;
    Resource *stream;
    uint8_t *bytes;
    D3D12_GPU_VIRTUAL_ADDRESS address;
    size_t cursor;
    uint64_t ticket;
} Page;
static Descriptors textures,rtvs,dsvs;
static ID3D12Device *device;
static ID3D12GraphicsCommandList *cmd;
static ID3D12CommandQueue *queue;
static ID3D12RootSignature *root;
static D3D12_GPU_VIRTUAL_ADDRESS finish_address;
static ID3D12Fence *fence;
static HANDLE event_done;
static uint64_t issued;
static Page pages[IN_FLIGHT],*page;
static IDXGIFactory4 *factory;
static LUID render_adapter;
static IDXGISwapChain3 *swap;
static int keep_backbuffers;
static BOOL allow_tearing;
static Resource *back[BACKBUFFERS];
static unsigned back_id;
static unsigned frame_no;
static Kernel kernel;
static _Alignas(64) float gpu_data[304];
static _Alignas(64) ClipPlane planes[6];
static unsigned calls,triangles,visible_count,uploaded_bytes;
static unsigned samples=2,coverage=1;
static int building_scene,method,no_pre,temporal;
static int serial_start;
static unsigned color_target=4,depth_target;
static int gpu_w,gpu_h;
static double timer_frequency;

static CPU descriptor(Descriptors *h,unsigned index){
    if(index>=h->capacity)fatal("Descriptor heap overflow");
    return (CPU){h->cpu.ptr+(SIZE_T)h->stride*index};
}
static GPU sampled(unsigned index){
    if(index>=textures.capacity)fatal("Texture index");
    return (GPU){textures.gpu.ptr+(UINT64)textures.stride*index};
}
static void descriptors(Descriptors *h,D3D12_DESCRIPTOR_HEAP_TYPE type,unsigned count,int shader) {
    D3D12_DESCRIPTOR_HEAP_DESC d={.Type=type,.NumDescriptors=count,
        .Flags=shader?D3D12_DESCRIPTOR_HEAP_FLAG_SHADER_VISIBLE:D3D12_DESCRIPTOR_HEAP_FLAG_NONE};
    VERIFY(DEV(CreateDescriptorHeap,&d,IID_CREATE(ID3D12DescriptorHeap,h->heap)));
    INV(h->heap,GetCPUDescriptorHandleForHeapStart,&h->cpu);
    if(shader)INV(h->heap,GetGPUDescriptorHandleForHeapStart,&h->gpu);
    h->stride=DEV(GetDescriptorHandleIncrementSize,type);
    h->capacity=count;
}
static void barrier(Resource *r,State from,State to,unsigned sub) {
    if(from==to)return;
    D3D12_RESOURCE_BARRIER b={.Type=D3D12_RESOURCE_BARRIER_TYPE_TRANSITION,
        .Transition={.pResource=r,.Subresource=sub,.StateBefore=from,.StateAfter=to}};
    CMD(ResourceBarrier,1,&b);
}
static void change(Resource *r,State from,State to){barrier(r,from,to,ALL_SUB);}
static Resource *allocate_memory(D3D12_HEAP_TYPE type,const D3D12_RESOURCE_DESC *d,State initial,
                                 const D3D12_CLEAR_VALUE *clear,int optional) {
    D3D12_HEAP_PROPERTIES h={.Type=type,.CreationNodeMask=1,.VisibleNodeMask=1};
    Resource *r=NULL;
    HRESULT result=DEV(CreateCommittedResource,&h,D3D12_HEAP_FLAG_NONE,d,initial,clear,IID_CREATE(ID3D12Resource,r));
    if(optional && result==E_OUTOFMEMORY)return NULL;
    VERIFY(result);
    return r;
}
static Resource *memory(D3D12_HEAP_TYPE type,const D3D12_RESOURCE_DESC *d,State initial,const D3D12_CLEAR_VALUE *clear){
    return allocate_memory(type,d,initial,clear,0);
}
static Resource *bytes(size_t size,D3D12_HEAP_TYPE heap,State initial){
    D3D12_RESOURCE_DESC d={.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER,.Width=size,.Height=1,.DepthOrArraySize=1,
        .MipLevels=1,.SampleDesc={1,0},.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR};
    return memory(heap,&d,initial,NULL);
}
static void *write_only(Resource *r) {
    void *dst=NULL;
    const D3D12_RANGE none={0,0};
    VERIFY(INV(r,Map,0,&none,&dst));
    return dst;
}
static void upload_unmap(Resource *r){INV(r,Unmap,0,NULL);}
static void root_init(void) {
    D3D12_DESCRIPTOR_RANGE ranges[]={
        {D3D12_DESCRIPTOR_RANGE_TYPE_SRV,16,0,0,0},
        {D3D12_DESCRIPTOR_RANGE_TYPE_SRV,3,16,0,0}
    };
    D3D12_ROOT_PARAMETER args[5]={
        {.ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV,.Descriptor={0,0},.ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL},
        {.ParameterType=D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS,.Constants={1,0,32},.ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL},
        {.ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE,.DescriptorTable={1,&ranges[0]},.ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL},
        {.ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE,.DescriptorTable={1,&ranges[1]},.ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL},
        {.ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV,.Descriptor={2,0},.ShaderVisibility=D3D12_SHADER_VISIBILITY_VERTEX},
    };
    D3D12_STATIC_SAMPLER_DESC sampler[3]={0};
    for(int i=0;i<3;i++){
        sampler[i].Filter=i?D3D12_FILTER_MIN_MAG_MIP_LINEAR:D3D12_FILTER_ANISOTROPIC;
        sampler[i].AddressU=sampler[i].AddressV=sampler[i].AddressW=i==1?D3D12_TEXTURE_ADDRESS_MODE_CLAMP:D3D12_TEXTURE_ADDRESS_MODE_WRAP;
        sampler[i].MaxAnisotropy=16;sampler[i].MaxLOD=D3D12_FLOAT32_MAX;
        sampler[i].ComparisonFunc=D3D12_COMPARISON_FUNC_ALWAYS;
        sampler[i].ShaderRegister=i;
        sampler[i].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
    }
    D3D12_ROOT_SIGNATURE_DESC d={5,args,3,sampler,D3D12_ROOT_SIGNATURE_FLAG_ALLOW_INPUT_ASSEMBLER_INPUT_LAYOUT};
    ID3DBlob *binary=NULL,*error=NULL;
    HRESULT hr=D3D12SerializeRootSignature(&d,D3D_ROOT_SIGNATURE_VERSION_1,&binary,&error);
    if(FAILED(hr))fatal("Root: %s",error?(char*)INV(error,GetBufferPointer):"invalid signature");
    VERIFY(DEV(CreateRootSignature,0,INV(binary,GetBufferPointer),INV(binary,GetBufferSize),IID_CREATE(ID3D12RootSignature,root)));
    RELEASE(binary);RELEASE(error);
}
static uint64_t submit(void) {
    VERIFY(CMD(Close));
    ID3D12CommandList *lists[]={(ID3D12CommandList*)cmd};
    INV(queue,ExecuteCommandLists,1,lists);
    uint64_t t=++issued;
    VERIFY(INV(queue,Signal,fence,t));
    page->ticket=t;
    return t;
}
static void wait_ticket(uint64_t t) {
    uint64_t completed=INV(fence,GetCompletedValue);
    if(completed==UINT64_MAX)fatal("Device removed 0x%08lx",(unsigned long)DEV(GetDeviceRemovedReason));
    if(completed>=t)return;
    VERIFY(INV(fence,SetEventOnCompletion,t,event_done));
    if(WaitForSingleObject(event_done,15000)!=WAIT_OBJECT_0)fatal("GPU queue timeout");
}
static void drain(void){
    VERIFY(INV(queue,Signal,fence,++issued));
    wait_ticket(issued);
}
static ID3D12PipelineState *last_pso;
static int last_strip;
static void begin_commands(void){
    page=&pages[(frame_no++)%IN_FLIGHT];
    wait_ticket(page->ticket);
    page->cursor=0;
    VERIFY(INV(page->alloc,Reset));
    VERIFY(CMD(Reset,page->alloc,NULL));
    CMD(SetGraphicsRootSignature,root);
    CMD(SetDescriptorHeaps,1,&textures.heap);
    CMD(SetGraphicsRootDescriptorTable,2,sampled(0));
    CMD(SetGraphicsRootDescriptorTable,3,sampled(16));
    if(finish_address)CMD(SetGraphicsRootConstantBufferView,4,finish_address);
    float zeros[32]={0};
    CMD(SetGraphicsRoot32BitConstants,1,32,zeros,0);
    calls=triangles=visible_count=uploaded_bytes=0;
    last_pso=NULL;
    last_strip=-1;
}
static uint64_t stream_data(const void *src,size_t n,size_t alignment) {
    size_t offset=ALIGN_SIZE(page->cursor,alignment);
    if(offset+n>DYNAMIC_SIZE)fatal("Frame upload page full");
    memcpy(page->bytes+offset,src,n);
    page->cursor=offset+n;
    uploaded_bytes+=(unsigned)n;
    return page->address+offset;
}
static void upload_frame(void){
    CMD(SetGraphicsRootConstantBufferView,0,stream_data(gpu_data,sizeof gpu_data,256));
}
static void constants(const void *src,unsigned offset,unsigned count){
    CMD(SetGraphicsRoot32BitConstants,1,count,src,offset);
}
static void gpu_init(void) {
    VERIFY(CreateDXGIFactory2(0,IID_CREATE(IDXGIFactory4,factory)));
    load_stage("factory");
    IDXGIFactory5 *f5=NULL;
    if(SUCCEEDED(INV(factory,QueryInterface,IID_CREATE(IDXGIFactory5,f5)))) {
        INV(f5,CheckFeatureSupport,DXGI_FEATURE_PRESENT_ALLOW_TEARING,&allow_tearing,sizeof allow_tearing);
        RELEASE(f5);
    }
    // Rank by dedicated memory with stable ties. Try the real device once
    // on the preferred adapter. Only open another driver if that fails.
    SIZE_T ceiling=SIZE_MAX;
    UINT skipped=0;
    DXGI_ADAPTER_DESC1 info={0};
    for(;;){
        IDXGIAdapter1 *best=NULL;
        UINT after=0;
        for(UINT i=0;;i++){
            IDXGIAdapter1 *a=NULL;
            if(FAILED(INV(factory,EnumAdapters1,i,&a)))break;
            DXGI_ADAPTER_DESC1 desc;
            if(SUCCEEDED(INV(a,GetDesc1,&desc)) && !(desc.Flags&DXGI_ADAPTER_FLAG_SOFTWARE) &&
               (desc.DedicatedVideoMemory<ceiling || (desc.DedicatedVideoMemory==ceiling && i>=skipped)) &&
               (!best || desc.DedicatedVideoMemory>info.DedicatedVideoMemory)){
                RELEASE(best);best=a;info=desc;after=i+1;
            }else RELEASE(a);
        }
        if(!best)fatal("A D3D12 device at feature level 11.0 is required.");
        load_stage("rank");
        HRESULT status=D3D12CreateDevice((IUnknown*)best,D3D_FEATURE_LEVEL_11_0,IID_CREATE(ID3D12Device,device));
        RELEASE(best);
        if(SUCCEEDED(status))break;
        ceiling=info.DedicatedVideoMemory;skipped=after;
    }
    render_adapter=info.AdapterLuid;
    load_stage("open");
    char id[384]={0};
    WideCharToMultiByte(CP_UTF8,0,info.Description,-1,id,sizeof id,NULL,NULL);
    log_line("GPU %s | D3D12 | VRAM %zu MiB | allow-tearing %d | CPU %s",id,info.DedicatedVideoMemory>>20,allow_tearing,kernel.name);
    D3D12_COMMAND_QUEUE_DESC q={.Type=D3D12_COMMAND_LIST_TYPE_DIRECT};
    VERIFY(DEV(CreateCommandQueue,&q,IID_CREATE(ID3D12CommandQueue,queue)));
    UINT64 frequency;
    VERIFY(INV(queue,GetTimestampFrequency,&frequency));
    timer_frequency=(double)frequency;
    VERIFY(DEV(CreateFence,0,D3D12_FENCE_FLAG_NONE,IID_CREATE(ID3D12Fence,fence)));
    event_done=CreateEventW(NULL,FALSE,FALSE,NULL);
    if(!event_done)fatal("GPU event");
    descriptors(&textures,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV,SRVS,1);
    descriptors(&rtvs,D3D12_DESCRIPTOR_HEAP_TYPE_RTV,RTVS,0);
    descriptors(&dsvs,D3D12_DESCRIPTOR_HEAP_TYPE_DSV,8,0);
    textures.count=23;rtvs.count=16;
    root_init();
    for(int i=0;i<IN_FLIGHT;i++) {
        Page *p=pages+i;
        VERIFY(DEV(CreateCommandAllocator,D3D12_COMMAND_LIST_TYPE_DIRECT,IID_CREATE(ID3D12CommandAllocator,p->alloc)));
        p->stream=bytes(DYNAMIC_SIZE,D3D12_HEAP_TYPE_UPLOAD,D3D12_RESOURCE_STATE_GENERIC_READ);
        p->bytes=write_only(p->stream);
        p->address=INV(p->stream,GetGPUVirtualAddress);
    }
    VERIFY(DEV(CreateCommandList,0,D3D12_COMMAND_LIST_TYPE_DIRECT,pages[0].alloc,NULL,IID_CREATE(ID3D12GraphicsCommandList,cmd)));
    VERIFY(CMD(Close));
}
static void backbuffers(void){
    UINT flags=allow_tearing?DXGI_SWAP_CHAIN_FLAG_ALLOW_TEARING:0;
    if(!swap){
        DXGI_SWAP_CHAIN_DESC1 d={.Width=screen_w,.Height=screen_h,.Format=RGBA,.SampleDesc={1,0},
          .BufferUsage=DXGI_USAGE_RENDER_TARGET_OUTPUT,.BufferCount=BACKBUFFERS,.Scaling=DXGI_SCALING_STRETCH,
          .SwapEffect=keep_backbuffers?DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL:DXGI_SWAP_EFFECT_FLIP_DISCARD,
          .AlphaMode=DXGI_ALPHA_MODE_IGNORE,.Flags=flags};
        IDXGISwapChain1 *s=NULL;
        HRESULT result=INV(factory,CreateSwapChainForHwnd,(IUnknown*)queue,window,&d,NULL,NULL,&s);
        if(FAILED(result)&&keep_backbuffers){
            keep_backbuffers=0;
            d.SwapEffect=DXGI_SWAP_EFFECT_FLIP_DISCARD;
            result=INV(factory,CreateSwapChainForHwnd,(IUnknown*)queue,window,&d,NULL,NULL,&s);
        }
        VERIFY(result);
        VERIFY(INV(s,QueryInterface,IID_CREATE(IDXGISwapChain3,swap)));
        RELEASE(s);
        INV(factory,MakeWindowAssociation,window,DXGI_MWA_NO_ALT_ENTER);
    }else{
        drain();
        for(int i=0;i<BACKBUFFERS;i++)RELEASE(back[i]);
        VERIFY(INV(swap,ResizeBuffers,BACKBUFFERS,screen_w,screen_h,RGBA,flags));
    }
    for(int i=0;i<BACKBUFFERS;i++){
        VERIFY(INV(swap,GetBuffer,i,IID_CREATE(ID3D12Resource,back[i])));
        DEV(CreateRenderTargetView,back[i],NULL,descriptor(&rtvs,i));
    }
}
static void present(void) {
    VERIFY(INV(swap,Present,0,allow_tearing?DXGI_PRESENT_ALLOW_TEARING:0));
}
#endif
