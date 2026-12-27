#ifndef EMBER_OVERLAY_H
#define EMBER_OVERLAY_H
#include "alphabet.h"

// GPU atlas. The illustrations on the left use the original RGBA samples.
// The right half contains antialiased glyphs from the local Windows font.
enum ArtId {CREST,EIGHT_ICON,RED_ICON,SPIN_RIM,STRIKE_ICON,SCORE_PANEL,ANGLE_FACE,CHOICE,CHOICE_ON,GAUGE,BUTTON,CONTROLS,ART_COUNT};
typedef struct {int x,y,w,h;} Sprite;
typedef struct {Sprite image;int advance;} Letter;
typedef struct {const char *key;int x,y;} Origin;
static const Origin artwork[]={
    {"crest",4,4},{"eight",1616,4},{"reds",1816,4},{"spinrim",1616,206},
    {"strike",1616,600},{"score",4,870},{"angle",1510,918},
    {"choice0",4,1198},{"choice1",4,1420},{"gauge",4,1644},{"button",1100,1200},
    {"controls",1360,1212}
};
_Static_assert(COUNT(artwork)==ART_COUNT,"interface atlas");
static Sprite images[ART_COUNT];
static Letter letters[2][COUNT(alphabet)];
static unsigned short letter_id[65536];
static const int font_sizes[]={36,52};
enum {ATLAS_W=4096,ATLAS_H=2048,FONT_W=2048};

static void raster_letters(uint32_t *pixels){
    HDC dc=CreateCompatibleDC(NULL);
    BITMAPINFO info={0};
    info.bmiHeader=(BITMAPINFOHEADER){sizeof(BITMAPINFOHEADER),FONT_W,-ATLAS_H,1,32,BI_RGB,0,0,0,0,0};
    uint32_t *bitmap=NULL;
    HBITMAP sheet=CreateDIBSection(dc,&info,DIB_RGB_COLORS,(void**)&bitmap,NULL,0);
    if(!dc||!sheet||!bitmap)fatal("Cannot allocate glyph atlas");
    HGDIOBJ old=SelectObject(dc,sheet);
    memset(bitmap,0,FONT_W*ATLAS_H*4);
    SetBkMode(dc,TRANSPARENT);
    SetTextColor(dc,RGB(255,255,255));
    int x=6,y=6;
    for(unsigned f=0;f<2;f++){
        HFONT font=CreateFontW(-font_sizes[f],0,0,0,f?FW_BOLD:FW_MEDIUM,FALSE,FALSE,FALSE,
          DEFAULT_CHARSET,OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,ANTIALIASED_QUALITY,
          DEFAULT_PITCH|FF_DONTCARE,f?L"KaiTi":L"Microsoft YaHei UI");
        if(!font)fatal("No interface font");
        HGDIOBJ before=SelectObject(dc,font);
        TEXTMETRICW metrics;
        if(!GetTextMetricsW(dc,&metrics))fatal("Cannot read font metrics");
        int h=metrics.tmHeight+6;
        for(unsigned i=0;i<COUNT(alphabet);i++){
            wchar_t ch=alphabet[i];
            SIZE sz;
            if(!GetTextExtentPoint32W(dc,&ch,1,&sz))fatal("Cannot measure text");
            int w=sz.cx+6;
            if(x+w>FONT_W-6){x=6;y+=h+6;}
            if(y+h>ATLAS_H-6)fatal("Glyph atlas overflow");
            letter_id[ch]=i;
            letters[f][i]=(Letter){{x+FONT_W,y,w,h},sz.cx};
            TextOutW(dc,x+3,y+3,&ch,1);
            x+=w+6;
        }
        x=6;y+=h+6;
        SelectObject(dc,before);DeleteObject(font);
    }
    GdiFlush();
    for(int j=0;j<ATLAS_H;j++)for(int i=0;i<FONT_W;i++)
        pixels[j*ATLAS_W+FONT_W+i]=0xffffffu|(bitmap[j*FONT_W+i]<<24);
    SelectObject(dc,old);DeleteObject(sheet);DeleteDC(dc);
}
static uint32_t *sheet_pixels;
static HANDLE letter_thread;
static DWORD WINAPI prepare_letters(LPVOID pixels){
    raster_letters(pixels);
    return 0;
}
static void begin_letters(void){
    sheet_pixels=allocate((size_t)ATLAS_W*ATLAS_H*4);
    SYSTEM_INFO sys;
    GetSystemInfo(&sys);
    if(!serial_start && sys.dwNumberOfProcessors>=4)
        letter_thread=CreateThread(NULL,0,prepare_letters,sheet_pixels,0,NULL);
}
static void interface_init(void){
    uint32_t *pixels=sheet_pixels;
    for(unsigned i=0;i<ART_COUNT;i++){
        Origin a=artwork[i];
        int w,h;
        uint8_t *p=picture(a.key,&w,&h);
        if(a.x+w>FONT_W||a.y+h>ATLAS_H)fatal("Oversize UI asset %s",a.key);
        for(int j=0;j<h;j++)
            memcpy(pixels+(a.y+j)*ATLAS_W+a.x,p+(size_t)j*w*4,w*4);
        images[i]=(Sprite){a.x,a.y,w,h};
        free(p);
    }
    load_stage("illustrations");
    if(letter_thread){
        if(WaitForSingleObject(letter_thread,INFINITE)!=WAIT_OBJECT_0)fatal("Font worker");
        CloseHandle(letter_thread);
        letter_thread=NULL;
    }else raster_letters(pixels);
    load_stage("fonts");
    begin_commands();
    material(13,RGBA,(const uint8_t*)pixels,ATLAS_W,ATLAS_H,0,1);
    load_stage("atlas");
    wait_ticket(submit());
    free_staging();
    free(pixels);
    sheet_pixels=NULL;
    load_stage("atlas_wait");
    log_line("HUD atlas %dx%d, %zu local glyphs",ATLAS_W,ATLAS_H,COUNT(alphabet));
}
typedef struct {float x,y,w,h,color,alpha,uv,kind;} SpriteQuad;
_Static_assert(sizeof(SpriteQuad)==32,"overlay stamp ABI");
typedef struct {float x,y,w,h;} Box;
typedef struct {Box rect;int id;} HitBox;
static struct {
    double scale,w,h,mx,my;
    unsigned count,buttons;
    SpriteQuad batch[2048];
    HitBox hit[72];
} ui;
static void layout(void) {
    ui.scale=fmin(1.48,fmin(screen_w/1450.,screen_h/850.));
    ui.w=screen_w/ui.scale;
    ui.h=screen_h/ui.scale;
}
static Box box(double x,double y,double w,double h){return (Box){x,y,w,h};}
static int inside(Box q,double x,double y){return x>=q.x && x<q.x+q.w && y>=q.y && y<q.y+q.h;}
static int hot(Box q,int id){
    if(ui.buttons==COUNT(ui.hit))fatal("Control list full");
    ui.hit[ui.buttons++]=(HitBox){q,id};
    return inside(q,ui.mx,ui.my);
}
static int action_at(double x,double y){
    for(unsigned j=ui.buttons;j--;){
        if(inside(ui.hit[j].rect,x,y))return ui.hit[j].id;
    }
    return 0;
}
static void enqueue(SpriteQuad q){
    if(ui.count==COUNT(ui.batch))fatal("Overlay capacity exceeded");
    ui.batch[ui.count++]=q;
}
static void paint(Box r,unsigned color,double alpha,double radius,double stroke){
    double s=ui.scale;
    if(r.w<=0 || r.h<=0 || alpha<=0.)return;
    enqueue((SpriteQuad){r.x*s,r.y*s,r.w*s,r.h*s,color,alpha,
        fmin(radius,.5*fmin(r.w,r.h))*s,-stroke*s});
}
static void line_ui(double x,double y,double a,double b,double width,unsigned color,double alpha){
    double s=ui.scale;
    enqueue((SpriteQuad){x*s,y*s,a*s,b*s,color,alpha,-width*s,0});
}
static void dot_ui(double x,double y,double r,unsigned color,double alpha){
    paint(box(x-r,y-r,2*r,2*r),color,alpha,r,0.);
}
static void sprite(Sprite tile,Box r,unsigned color,double alpha){
    double s=ui.scale;
    enqueue((SpriteQuad){r.x*s,r.y*s,r.w*s,r.h*s,color,alpha,
        tile.x+tile.y*4096,tile.w+tile.h*4096});
}
static void icon(int i,Box r){
    sprite(images[i],r,0xffffff,1.);
}
enum Align {LEFT_TEXT,CENTRE_TEXT,RIGHT_TEXT};
static double text_width(const wchar_t *s,double size) {
    int f=size>=20.,advance=0;
    for(;*s;s++)advance+=letters[f][letter_id[*s]].advance;
    return advance*size/font_sizes[f];
}
static void label(double x,double y,double size,unsigned rgb,int align,const wchar_t *s){
    int f=size>=20.;
    double k=size/font_sizes[f];
    if(align)x-=text_width(s,size)*.5*align;
    for(;*s;s++){
        Letter a=letters[f][letter_id[*s]];
        if(*s!=' '){
            double left=round((x-3.*k)*ui.scale)/ui.scale;
            double top=round((y-.5*a.image.h*k)*ui.scale)/ui.scale;
            sprite(a.image,box(left,top,a.image.w*k,a.image.h*k),rgb,1.);
        }
        x+=a.advance*k;
    }
}
static void centre(double x,double y,double size,unsigned rgb,const wchar_t *s){
    label(x,y,size,rgb,CENTRE_TEXT,s);
}

// Stable HUD regions can stay directly on each preserved swap image.
// Group adjacent stamps, keeping the original blend order for any region
// touched by the scene, previous controls, hover state or changed text.
enum {HUD_GROUPS=48};
typedef struct {unsigned start,count;TileRect cells;} HudGroup;
typedef struct {HudGroup group[HUD_GROUPS];unsigned count;SpriteQuad items[2048];} HudPage;
static HudPage saved_hud[BACKBUFFERS];
static HudGroup layers[HUD_GROUPS];
static unsigned layers_used,layer_start;
static void boundary(void){
    if(ui.count==layer_start)return;
    if(layers_used>=HUD_GROUPS)fatal("Too many overlay layers");
    layers[layers_used++]=(HudGroup){.start=layer_start,.count=ui.count-layer_start};
    layer_start=ui.count;
}
static TileRect layer_area(HudGroup group){
    Region rect=no_region();
    for(unsigned i=0;i<group.count;i++){
        SpriteQuad q=ui.batch[group.start+i];
        double x=q.x,y=q.y,r=x+q.w,b=y+q.h,pad=1.;
        if(q.uv<0.){
            r=fmax(x,q.w);b=fmax(y,q.h);x=fmin(x,q.w);y=fmin(y,q.h);
            pad-=q.uv*.5;
        }
        rect.x0=fmin(rect.x0,(x-pad)*samples);rect.x1=fmax(rect.x1,(r+pad)*samples);
        rect.y0=fmin(rect.y0,(screen_h-b-pad)*samples);rect.y1=fmax(rect.y1,(screen_h-y+pad)*samples);
    }
    return footprint(rect);
}
static void interface_tiles(int reuse){
    HudPage *page=saved_hud+back_id;
    uint64_t redraw=0;
    uint64_t (*dirty)[ROW_WORDS]=cache.shown[back_id];
    if(reuse)for(int j=0;j<cache.rows;j++)for(int w=0;w<ROW_WORDS;w++)
        dirty[j][w]|=cache.mask[j][w];
    unsigned n=0;
    for(unsigned i=0;i<layers_used;i++){
        HudGroup *next=layers+i;
        HudGroup old=page->group[i];
        const SpriteQuad *src=ui.batch+next->start;
        size_t bytes=next->count*sizeof *src;
        if(reuse && i<page->count && old.start==next->start && old.count==next->count &&
           !memcmp(page->items+old.start,src,bytes)){
            next->cells=old.cells;
            continue;
        }
        next->cells=layer_area(*next);
        if(reuse){
            if(i<page->count)include_tiles(dirty,old.cells);
            include_tiles(dirty,next->cells);
            redraw|=UINT64_C(1)<<i;
        }
        memcpy(page->items+next->start,src,bytes);
        page->group[i]=*next;
    }
    if(reuse)for(unsigned i=layers_used;i<page->count;i++)include_tiles(dirty,page->group[i].cells);
    page->count=layers_used;
    if(!reuse)return;
    // Restore any intersecting layer in full before drawing it, even if it
    // only touched a single dirty pixel. Otherwise translucent edges darken.
    uint64_t previous;
    do{
        previous=redraw;
        for(unsigned i=0;i<layers_used;i++){
            const uint64_t bit=UINT64_C(1)<<i;
            if(redraw&bit)continue;
            if(intersects_mask(dirty,layers[i].cells)){
                include_tiles(dirty,layers[i].cells);
                redraw|=bit;
            }
        }
    }while(previous!=redraw);
    while(redraw){
        const HudGroup *group=layers+__builtin_ctzll(redraw);
        memcpy(ui.batch+n,page->items+group->start,group->count*sizeof(SpriteQuad));
        n+=group->count;
        redraw&=redraw-1;
    }
    ui.count=n;
}
static void submit_interface(void){
    draw_dynamic(OVERLAY,ui.batch,ui.count);
}
#endif
