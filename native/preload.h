#ifndef EMBER_PRELOAD_H
#define EMBER_PRELOAD_H
// Decode embedded pixel data while D3D creates the device and pipelines.
// Only the main thread touches WIC, the command list, and the upload heap.
// Workers terminate as soon as the one-time queue is empty.
typedef struct {
    Asset asset;
    HANDLE ready;
    uint8_t *rgba;
    int w,h;
    double time;
} PictureJob;
static struct {
    PictureJob job[32];
    unsigned count,threads;
    HANDLE worker[4];
    LONG next;
    double waited;
} preload;
static DWORD WINAPI unpack_worker(LPVOID ignored){
    (void)ignored;
    for(;;){
        unsigned index=(unsigned)InterlockedIncrement(&preload.next)-1;
        if(index>=preload.count)break;
        PictureJob *q=preload.job+index;
        double start=now();
        q->rgba=unpack_raster(q->asset.p,q->asset.n,&q->w,&q->h);
        q->time=now()-start;
        SetEvent(q->ready);
    }
    return 0;
}
static void queue_picture(Asset a){
    if(!raster_file(a.p,a.n) || preload.count>=COUNT(preload.job))return;
    for(unsigned i=0;i<preload.count;i++)if(preload.job[i].asset.p==a.p)return;
    HANDLE ready=CreateEventW(NULL,TRUE,FALSE,NULL);
    if(ready)preload.job[preload.count++]=(PictureJob){.asset=a,.ready=ready};
}
static void begin_pictures(int include_hud){
    SYSTEM_INFO sys;
    GetSystemInfo(&sys);
    if(sys.dwNumberOfProcessors<2)return;
    int workers=sys.dwNumberOfProcessors>=8?4:sys.dwNumberOfProcessors>=4?2:1;
    // The scene consumes the first batch before HUD rasterization starts.
    queue_picture(asset("indirect"));queue_picture(asset("scratches"));
    queue_picture(asset("numbers"));queue_picture(asset("labels"));queue_picture(asset("artwork"));
    if(include_hud)for(unsigned i=0;i<COUNT(directory);i++)
        if(directory[i].key)queue_picture(directory[i].data);
    if(workers>(int)preload.count)workers=(int)preload.count;
    for(int i=0;i<workers;i++){
        HANDLE thread=CreateThread(NULL,0,unpack_worker,NULL,0,NULL);
        if(thread)preload.worker[preload.threads++]=thread;
    }
}
static uint8_t *take_picture(Asset a,int *w,int *h){
    if(preload.threads)for(unsigned i=0;i<preload.count;i++){
        PictureJob *q=preload.job+i;
        if(q->asset.p!=a.p)continue;
        double start=now();
        if(WaitForSingleObject(q->ready,INFINITE)!=WAIT_OBJECT_0)fatal("Texture worker");
        preload.waited+=now()-start;
        if(!q->rgba)break;
        uint8_t *pixels=q->rgba;
        *w=q->w;*h=q->h;q->rgba=NULL;
        return pixels;
    }
    return unpack_raster(a.p,a.n,w,h);
}
static void end_pictures(void){
    for(unsigned i=0;i<preload.threads;i++){
        WaitForSingleObject(preload.worker[i],INFINITE);
        CloseHandle(preload.worker[i]);
    }
    double work=0.;
    for(unsigned i=0;i<preload.count;i++){
        CloseHandle(preload.job[i].ready);
        free(preload.job[i].rgba);
        work+=preload.job[i].time;
    }
    if(preload.threads)
        log_line("Texture workers %u, %u jobs, %.2f ms combined, %.2f ms main thread wait",
            preload.threads,preload.count,work*1000.,preload.waited*1000.);
    memset(&preload,0,sizeof preload);
}
#endif
