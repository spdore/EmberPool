#ifndef EMBER_COUNTERS_H
#define EMBER_COUNTERS_H
// One short deterministic diagnostic run. Keep the two query streams
// completely separate from the normal benchmark and timestamp profiler.
enum { COUNTER_LIMIT=8192, COUNTER_FRAMES=24 };
typedef D3D12_QUERY_DATA_PIPELINE_STATISTICS GpuCounters;
static struct {
    ID3D12QueryHeap *pipe_heap,*pixels_heap;
    Resource *read;
    unsigned count;
    int active,open;
    enum Pass kind[COUNTER_LIMIT];
} counts;
static void counters_start(void){
    if(!counts.read){
        D3D12_QUERY_HEAP_DESC d={.Type=D3D12_QUERY_HEAP_TYPE_PIPELINE_STATISTICS,.Count=COUNTER_LIMIT};
        VERIFY(DEV(CreateQueryHeap,&d,IID_CREATE(ID3D12QueryHeap,counts.pipe_heap)));
        d.Type=D3D12_QUERY_HEAP_TYPE_OCCLUSION;
        VERIFY(DEV(CreateQueryHeap,&d,IID_CREATE(ID3D12QueryHeap,counts.pixels_heap)));
        counts.read=bytes(COUNTER_LIMIT*(sizeof(GpuCounters)+8),D3D12_HEAP_TYPE_READBACK,COPY_IN);
    }
    counts.count=0;counts.open=0;counts.active=1;
}
static void counters_close(void){
    if(!counts.open)return;
    CMD(EndQuery,counts.pixels_heap,D3D12_QUERY_TYPE_OCCLUSION,counts.count);
    CMD(EndQuery,counts.pipe_heap,D3D12_QUERY_TYPE_PIPELINE_STATISTICS,counts.count);
    counts.open=0;counts.count++;
}
static void counters_open(enum Pass pass){
    if(counts.open && counts.kind[counts.count]==pass)return;
    counters_close();
    if(counts.count>=COUNTER_LIMIT)fatal("Too many instrumentation regions");
    counts.kind[counts.count]=pass;
    CMD(BeginQuery,counts.pipe_heap,D3D12_QUERY_TYPE_PIPELINE_STATISTICS,counts.count);
    CMD(BeginQuery,counts.pixels_heap,D3D12_QUERY_TYPE_OCCLUSION,counts.count);
    counts.open=1;
}
static void counters_finish(const char *scene){
    static const char *names[PASS_COUNT]={
        [RESTORE]="restore",[RESTORE_COLOR]="color",[TILE_RESOLVE]="tiles",
        [DEPTH_ONLY]="depth",[GLASS]="glass",[FLOOR]="floor",[LOUNGE]="lounge",
        [BOTTLE]="bottle",[ART]="art",[FRAME]="frame",[BED]="bed",[RAILS]="rails",
        [SHAFT]="shadow",[CUE]="cue",[BALL]="ball",[CONTACT]="contact",[STAMP]="stamp",
        [GLOW]="glow",[PATH]="path",[TOP_PATH]="path2",[PULSE]="skill",[RUB]="rub",
        [DUST]="dust",[TEMPORAL]="temporal",[RESOLVE]="resolve",[OVERLAY]="HUD",
        [WALL_PLAIN]="plain",[WALL_WOOD]="wood",[WALL_LAMP]="lamp",
        [CAPTURE_PAGE]="save-page",[RESTORE_PAGE]="load-page"
    };
    counts.active=0;
    if(!counts.count || counts.open)fatal("Invalid pipeline counters");
    size_t offset=counts.count*sizeof(GpuCounters);
    begin_commands();
    CMD(ResolveQueryData,counts.pipe_heap,D3D12_QUERY_TYPE_PIPELINE_STATISTICS,0,counts.count,counts.read,0);
    CMD(ResolveQueryData,counts.pixels_heap,D3D12_QUERY_TYPE_OCCLUSION,0,counts.count,counts.read,offset);
    wait_ticket(submit());
    const GpuCounters *v=NULL;
    VERIFY(INV(counts.read,Map,0,NULL,(void**)&v));
    const uint64_t *coverage_data=(const uint64_t *)(v+counts.count);
    struct Total {uint64_t vs,tris,clip,ps,passed;} rows[PASS_COUNT]={0};
    for(unsigned j=0;j<counts.count;j++){
        struct Total *p=rows+counts.kind[j];
        p->vs+=v[j].VSInvocations;
        p->tris+=v[j].IAPrimitives;
        p->clip+=v[j].CPrimitives;
        p->ps+=v[j].PSInvocations;
        p->passed+=coverage_data[j];
    }
    D3D12_RANGE empty={0,0};
    INV(counts.read,Unmap,0,&empty);
    log_line("Counters %s over %u frames: vertices triangles raster pixel-shader samples-passed",scene,COUNTER_FRAMES);
    for(int i=0;i<PASS_COUNT;i++){
        struct Total r=rows[i];
        if(!r.tris)continue;
        const double k=1./COUNTER_FRAMES;
        log_line("  %-12s %8.0f %8.0f %8.0f %10.0f %10.0f",names[i]?names[i]:"unknown",r.vs*k,r.tris*k,r.clip*k,r.ps*k,r.passed*k);
    }
}
#endif
