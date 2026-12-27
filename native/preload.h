#ifndef EMBER_PRELOAD_H
#define EMBER_PRELOAD_H
// Decode embedded pixel data while D3D creates the device and pipelines.
// Each worker opens its own WIC factory only if it sees a PNG. Only the
// main thread touches the command list and the upload heap.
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
    IWICImagingFactory *decoder=NULL;
    int initialized=0;
    for(;;){
        unsigned index=(unsigned)InterlockedIncrement(&preload.next)-1;
        if(index>=preload.count)break;
        PictureJob *q=preload.job+index;
        double start=now();
        Asset a=q->asset;
        if(raster_file(a.p,a.n))q->rgba=unpack_raster(a.p,a.n,&q->w,&q->h);
        else {
            if(!initialized && SUCCEEDED(CoInitializeEx(NULL,COINIT_MULTITHREADED))){
                initialized=1;
                CoCreateInstance(&CLSID_WICImagingFactory,NULL,CLSCTX_INPROC_SERVER,
                                 &IID_IWICImagingFactory,(void**)&decoder);
            }
            if(decoder)q->rgba=decode(decoder,a.p,a.n,&q->w,&q->h);
        }
        q->time=now()-start;
        SetEvent(q->ready);
    }
    if(decoder)IWICImagingFactory_Release(decoder);
    if(initialized)CoUninitialize();
    return 0;
}
static void queue_picture(Asset a){
    static const unsigned char png[]={137,80,78,71,13,10,26,10};
    if(preload.count>=COUNT(preload.job))return;
    if(!raster_file(a.p,a.n) && (a.n<8 || memcmp(a.p,png,8)))return;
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
    if(raster_file(a.p,a.n))return unpack_raster(a.p,a.n,w,h);
    return decode(wic,a.p,a.n,w,h);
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
