#ifndef EMBER_TIMING_H
#define EMBER_TIMING_H
// Diagnostic runs only. Do not poll the GPU or read individual timings
// while it is still working on a frame.
enum {PROFILE_FRAMES=256,BASE_MARKERS=11,MARKERS=BASE_MARKERS+SHELL_COUNT+GLASS_COUNT+3};
static int detailed;
static struct {
    ID3D12QueryHeap *heap;
    Resource *times;
    unsigned count;
    int enabled;
} probe;
static void profile_begin(void){
    D3D12_QUERY_HEAP_DESC d={.Type=D3D12_QUERY_HEAP_TYPE_TIMESTAMP,.Count=PROFILE_FRAMES*MARKERS};
    if(!probe.heap){
        VERIFY(DEV(CreateQueryHeap,&d,IID_CREATE(ID3D12QueryHeap,probe.heap)));
        probe.times=bytes((size_t)d.Count*8,D3D12_HEAP_TYPE_READBACK,COPY_IN);
    }
    probe.count=0;probe.enabled=1;
}
static inline void profile_stamp(void){
    if(!probe.enabled)return;
    if(probe.count>=PROFILE_FRAMES*MARKERS)fatal("Timestamp overflow");
    CMD(EndQuery,probe.heap,D3D12_QUERY_TYPE_TIMESTAMP,probe.count);
    probe.count++;
}
// For fixed traces only. Time whole GPU frames around discontinuities like
// a stroke, resize or a new view, without a CPU/GPU roundtrip per sample.
static struct {
    ID3D12QueryHeap *heap;
    Resource *data;
    int active;
    unsigned next;
} cadence;
static void cadence_begin(unsigned frames){
    D3D12_QUERY_HEAP_DESC d={.Type=D3D12_QUERY_HEAP_TYPE_TIMESTAMP,.Count=frames*2};
    VERIFY(DEV(CreateQueryHeap,&d,IID_CREATE(ID3D12QueryHeap,cadence.heap)));
    cadence.data=bytes((size_t)d.Count*8,D3D12_HEAP_TYPE_READBACK,COPY_IN);
    cadence.next=0;
    cadence.active=1;
}
static inline void cadence_stamp(void){
    if(__builtin_expect(!cadence.active,1))return;
    CMD(EndQuery,cadence.heap,D3D12_QUERY_TYPE_TIMESTAMP,cadence.next);
    cadence.next++;
}
static const uint64_t *cadence_read(unsigned frames){
    cadence.active=0;
    if(cadence.next!=frames*2)fatal("Incomplete frame trace");
    begin_commands();
    CMD(ResolveQueryData,cadence.heap,D3D12_QUERY_TYPE_TIMESTAMP,0,cadence.next,cadence.data,0);
    wait_ticket(submit());
    const uint64_t *times=NULL;
    VERIFY(INV(cadence.data,Map,0,NULL,(void**)&times));
    return times;
}
static void cadence_release(void){
    D3D12_RANGE empty={0,0};
    INV(cadence.data,Unmap,0,&empty);
    RELEASE(cadence.heap);RELEASE(cadence.data);
}
static void profile_end(void) {
    probe.enabled=0;
    int stride=detailed?MARKERS:BASE_MARKERS;
    if(probe.count!=PROFILE_FRAMES*(unsigned)stride)fatal("Incomplete pass trace: %u",probe.count);
    begin_commands();
    CMD(ResolveQueryData,probe.heap,D3D12_QUERY_TYPE_TIMESTAMP,0,probe.count,probe.times,0);
    wait_ticket(submit());
    const uint64_t *times=NULL;
    VERIFY(INV(probe.times,Map,0,NULL,(void**)&times));
    static const char *names[]={"rails","cloth","frame","depth","floor","bottles","lounge","glass+halo","balls+shadows","resolve"};
    double total=0.;
    for(int i=0;i<stride-1;i++){
        double sum=0.;
        for(int k=0;k<PROFILE_FRAMES;k++)sum+=times[stride*k+i+1]-times[stride*k+i];
        double us=sum*1e6/(PROFILE_FRAMES*timer_frequency);
        total+=us;
        if(!detailed)log_line("   %-16s %.2f us",names[i],us);
        else log_line("   pass%02d %.2f us",i,us);
    }
    D3D12_RANGE empty={0,0};
    INV(probe.times,Unmap,0,&empty);
    log_line("   total %.2f us",total);
}
static ID3D12GraphicsCommandList5 *vrs_cmd;
static int diagnostic_rate;
static void check_shading(void){
    D3D12_FEATURE_DATA_D3D12_OPTIONS6 opt={0};
    if(SUCCEEDED(DEV(CheckFeatureSupport,D3D12_FEATURE_D3D12_OPTIONS6,&opt,sizeof opt)) &&
       opt.VariableShadingRateTier>0 && SUCCEEDED(INV(cmd,QueryInterface,IID_CREATE(ID3D12GraphicsCommandList5,vrs_cmd)))){
        log_line("Variable shading tier %d, tile %u, test mode %d",opt.VariableShadingRateTier,opt.ShadingRateImageTileSize,diagnostic_rate);
    }else diagnostic_rate=0;
}
static void shade_rate(int rate){
    if(vrs_cmd && diagnostic_rate)INV(vrs_cmd,RSSetShadingRate,rate?D3D12_SHADING_RATE_2X2:D3D12_SHADING_RATE_1X1,NULL);
}
#endif
