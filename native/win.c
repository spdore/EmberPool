// Native Win32 host. No browser, framework or external runtime.
#define WINVER 0x0A00
#define _WIN32_WINNT 0x0A00
#define WIN32_LEAN_AND_MEAN
#ifndef UNICODE
#define UNICODE
#endif
#define _UNICODE
#define COBJMACROS
#define WIDL_C_INLINE_WRAPPERS
#include <initguid.h>
#include <windows.h>
#include <windowsx.h>
#include <mmsystem.h>
#include <wincodec.h>
#include <objbase.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdarg.h>
#include <string.h>
#include <math.h>
#include <wchar.h>
#include <time.h>
#undef far
#undef near
#include "kernel.h"

__declspec(dllexport) DWORD NvOptimusEnablement = 1;
__declspec(dllexport) DWORD AmdPowerXpressRequestHighPerformance = 1;

static HWND window;
static int screen_w, screen_h, running=1, headless=0,draw_hud=0;
static double clock_scale;
static FILE *report;
static IWICImagingFactory *wic;
static const uint8_t *assets;
static size_t assets_len;
static double now(void) {
    LARGE_INTEGER t;
    QueryPerformanceCounter(&t);
    return t.QuadPart*clock_scale;
}
static void log_line(const char *fmt,...) {
    if(!report)return;
    va_list ap;
    va_start(ap,fmt);
    vfprintf(report,fmt,ap);
    fprintf(report,"\n");
    fflush(report);
    va_end(ap);
}
static double load_mark;
static void load_stage(const char *name){
    if(load_mark==0.)return;
    double t=now();
    log_line("startup %-18s %.3f ms",name,(t-load_mark)*1000.);
    load_mark=t;
}
static _Noreturn void fatal(const char *fmt,...) {
    char msg[4096];
    va_list ap;
    va_start(ap,fmt);
    vsnprintf(msg,sizeof msg,fmt,ap);
    va_end(ap);
    log_line("ERROR %s",msg);
    if(!headless)MessageBoxA(window,msg,"Ember Pool",MB_OK|MB_ICONERROR);
    exit(2);
}
static void *allocate(size_t n){
    void *p=calloc(1,n);
    if(!p)fatal("Allocation failed (%zu bytes)",n);
    return p;
}
static uint8_t *decode(IWICImagingFactory *factory,const void *bytes,size_t size,int *w,int *h) {
    IWICStream *s=NULL;
    IWICBitmapDecoder *d=NULL;
    IWICBitmapFrameDecode *frame=NULL;
    IWICFormatConverter *c=NULL;
    UINT width,height;
    if(FAILED(IWICImagingFactory_CreateStream(factory,&s)) ||
       FAILED(IWICStream_InitializeFromMemory(s,(BYTE*)bytes,(DWORD)size)) ||
       FAILED(IWICImagingFactory_CreateDecoderFromStream(factory,(IStream*)s,NULL,WICDecodeMetadataCacheOnDemand,&d)) ||
       FAILED(IWICBitmapDecoder_GetFrame(d,0,&frame)) ||
       FAILED(IWICBitmapFrameDecode_GetSize(frame,&width,&height)) ||
       FAILED(IWICImagingFactory_CreateFormatConverter(factory,&c)) ||
       FAILED(IWICFormatConverter_Initialize(c,(IWICBitmapSource*)frame,&GUID_WICPixelFormat32bppRGBA,
                WICBitmapDitherTypeNone,NULL,0,WICBitmapPaletteTypeCustom)))fatal("WIC decoder");
    uint8_t *rgba=allocate((size_t)width*height*4);
    if(FAILED(IWICFormatConverter_CopyPixels(c,NULL,width*4,width*height*4,rgba)))fatal("WIC pixels");
    IWICFormatConverter_Release(c);
    IWICBitmapFrameDecode_Release(frame);
    IWICBitmapDecoder_Release(d);
    IWICStream_Release(s);
    *w=(int)width;*h=(int)height;
    return rgba;
}


static void save_pixels(const wchar_t *name,const uint8_t *rgba,int w,int h) {
    FILE *out=_wfopen(name,L"wb");
    if(!out)fatal("Screenshot output");
    // BMP with positive height is stored bottom-up.
    BITMAPFILEHEADER fh={0x4d42,54+w*h*4,0,0,54};
    BITMAPINFOHEADER ih={40,w,h,1,32,BI_RGB,0,0,0,0,0};
    fwrite(&fh,sizeof fh,1,out);fwrite(&ih,sizeof ih,1,out);
    fwrite(rgba,4,(size_t)w*h,out);
    fclose(out);
}
#include "render.h"

static int poll_window(void){
    MSG msg;
    while(PeekMessageW(&msg,NULL,0,0,PM_REMOVE)){
        if(msg.message==WM_QUIT)running=0;
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    return running;
}

#include "live.h"
#include "audio.h"
#include "run.h"

int WINAPI wWinMain(HINSTANCE app,HINSTANCE prev,LPWSTR args,int mode){
    (void)prev;(void)mode;
    headless=wcsstr(args,L"--test")!=NULL;
    draw_hud=!headless || wcsstr(args,L"--hud") || wcsstr(args,L"--input-test") || wcsstr(args,L"--startup");
    if(headless)report=_wfopen(L"work/reports/native.log",L"wb");
    LARGE_INTEGER f;
    QueryPerformanceFrequency(&f);
    clock_scale=1./f.QuadPart;
    const double start=now();
    if(headless && wcsstr(args,L"--startup"))load_mark=start;
    HRSRC source=FindResourceW(app,MAKEINTRESOURCEW(20),RT_RCDATA);
    if(!source)fatal("Asset archive missing");
    assets=LockResource(LoadResource(app,source));
    assets_len=SizeofResource(app,source);
    open_archive(assets,assets_len);
    log_line("Assets %zu bytes, %u entries in %.2f ms",assets_len,file_count,(now()-start)*1000.);
    if(headless && wcsstr(args,L"--check-assets"))check_archive();
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if(FAILED(CoInitializeEx(NULL,COINIT_APARTMENTTHREADED)) ||
       FAILED(CoCreateInstance(&CLSID_WICImagingFactory,NULL,CLSCTX_INPROC_SERVER,
                               &IID_IWICImagingFactory,(void**)&wic)))fatal("Image service");
    if(headless && wcsstr(args,L"--check-assets")){
        check_rasters();
        begin_pictures(1);check_rasters();end_pictures();
    }
    screen_w=GetSystemMetrics(SM_CXSCREEN);
    screen_h=GetSystemMetrics(SM_CYSCREEN);
    log_line("Desktop %dx%d",screen_w,screen_h);
    if(headless){
        const wchar_t *param=wcsstr(args,L"--size=");
        int a,b;
        if(param && swscanf(param+7,L"%dx%d",&a,&b)==2 && a>320 && a<=7680 && b>200 && b<=4320) {
            screen_w=a;screen_h=b;
        }
    }
    WNDCLASSW wc={0};
    wc.style=CS_OWNDC|CS_HREDRAW|CS_VREDRAW;
    wc.lpfnWndProc=window_proc;wc.hInstance=app;
    wc.hCursor=LoadCursorW(NULL,IDC_ARROW);
    wc.hIcon=LoadIconW(app,MAKEINTRESOURCEW(1));
    wc.lpszClassName=L"EmberNative";
    if(!RegisterClassW(&wc))fatal("Window registration failed");
    window=CreateWindowExW(0,wc.lpszClassName,L"余烬台球 · Ember",WS_POPUP,
       0,0,screen_w,screen_h,NULL,NULL,app,NULL);
    if(!window)fatal("Window allocation failed");
    load_stage("window");
    run(args,start);
    DestroyWindow(window);
    IWICImagingFactory_Release(wic);CoUninitialize();
    free(archive_heap);
    if(report)fclose(report);
    return 0;
}
