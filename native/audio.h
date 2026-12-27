#ifndef EMBER_AUDIO_H
#define EMBER_AUDIO_H
#include "jazz.h"
// Single-producer event ring. The device thread owns every oscillator,
// sample cursor, envelope and wave buffer. No mixer work on the game thread.
enum {SOUND_QUEUE=64, MAX_FX=20, AUDIO_PAGES=4};
typedef struct {int id,skill,step;float level,pan;} CueEvent;
typedef struct {const int16_t *p;int n;} Clip;
typedef struct {Clip clip;double cursor,rate;float left,right;} Voice;
static const char *const records[]={"fx-cue","fx-cue2","fx-cueSoft","fx-hit","fx-hit2","fx-hit3",
    "fx-hitSoft","fx-hitSoft2","fx-rail","fx-rail2","fx-pot","fx-chalk"};
static struct {
    _Alignas(64) LONG read;
    _Alignas(64) LONG write;
    _Alignas(64) LONG stop,config,song,ready;
    HANDLE thread,wake;
    CueEvent events[SOUND_QUEUE];
} radio;
static struct {
    Trio band;
    Clip clips[COUNT(records)];
    Voice fx[MAX_FX];
    unsigned n,round[7];
    int16_t chime[5][19200];
    int step,dense,duck_frames;
    uint32_t rnd;
    float music,sfx;
} mix;
static inline LONG read_atomic(LONG *p){return InterlockedCompareExchange(p,0,0);}
static void sound_event(int id,double energy,double x){
    if(energy<.06 || !radio.thread || !read_atomic(&radio.ready))return;
    LONG at=read_atomic(&radio.write),next=(at+1)%SOUND_QUEUE;
    if(next==read_atomic(&radio.read))return;
    radio.events[at]=(CueEvent){id,play.stick.skill,play.game.shot.steps,energy,limit(x,-1.,1.)*.61};
    InterlockedExchange(&radio.write,next);
}
static void mix_init(void){
    build_trio();
    for(unsigned j=0;j<COUNT(records);j++){
        Asset a=asset(records[j]);
        mix.clips[j]=(Clip){(const int16_t*)a.p,a.n/2};
    }
    for(int j=0;j<5;j++){
        const double start[]={728.,105.,780.,410.,275.},end[]={502.,48.,1040.,820.,132.};
        double phase=0.;
        for(unsigned i=0;i<COUNT(mix.chime[0]);i++){
            double t=i/(double)RATE;
            double f=start[j]*pow(end[j]/start[j],fmin(t/.26,1.));
            phase+=f*TAU/RATE;
            mix.chime[j][i]=(int16_t)(13042.*sin(phase)*exp(-t*(j==0?85.:17.)));
        }
    }
    mix.rnd=471317;
    mix.step=-10;
    start_song(&mix.band,0);
}
static void begin_sound(CueEvent e){
    int layer=0;
    if(e.id==STRIKE){mix.step=-10;mix.duck_frames=RATE*5/4;}
    if(e.id==TAP){
        if(e.step-mix.step>5 || e.step<mix.step){mix.step=e.step;mix.dense=0;}
        if(mix.dense>=3)return;
        layer=mix.dense++;
    }
    if(mix.n>=MAX_FX)return;
    int take=mix.round[e.id]++%6;
    double gain=fmin(1.,pow(e.level,.65)*.56+(e.id==POCKET?.5:0.));
    Clip clip={0};
    switch(e.id){
    case STRIKE:clip=mix.clips[e.level<1.?2:take%2];break;
    case TAP:clip=mix.clips[e.level<1.18?6+take%2:3+take%3];gain*=layer==2?.32:layer?.57:1.;break;
    case CUSHION:clip=mix.clips[8+take%2];gain*=.48;break;
    case POCKET:clip=mix.clips[10];break;
    case CHALK:clip=mix.clips[11];break;
    case POWER:case CLICK:
        clip=(Clip){mix.chime[e.id==CLICK?0:e.skill],e.id==CLICK?4500:19200};
        gain=e.id==CLICK?.18:.27;break;
    default:return;
    }
    mix.fx[mix.n++]=(Voice){clip,-layer*(RATE*.005),.986+.028*uniform01(&mix.rnd),
        gain*sqrt(.5-.5*e.pan),gain*sqrt(.5+.5*e.pan)};
}
static void mixer(int16_t *out){
    const int config=read_atomic(&radio.config);
    const int muted=config&(1<<15),suspended=config&(1<<14);
    float music=muted||suspended?0.f:(config&127)*.0068f;
    float effects=suspended?0.f:((config>>7)&127)*.01f;
    int track=read_atomic(&radio.song);
    if(track!=mix.band.song){
        start_song(&mix.band,track);
        mix.music=0.f;
    }
    LONG read=read_atomic(&radio.read);
    LONG end=read_atomic(&radio.write);
    for(;read!=end;read=(read+1)%SOUND_QUEUE)
        if(!suspended)begin_sound(radio.events[read]);
    InterlockedExchange(&radio.read,read);
    float sound[BLOCK_FRAMES*2]={0},song[BLOCK_FRAMES*2]={0};
    if(music>0.f || mix.music>.00003f){
        trio_out(&mix.band,song,BLOCK_FRAMES);
        if(mix.band.frame>=(unsigned)charts[track].frames){
            int step=(config&(1<<16))?1+random32(&mix.rnd)%(COUNT(setlist)-1):1;
            int next=(track+step)%(int)COUNT(setlist);
            if(InterlockedCompareExchange(&radio.song,next,track)==track && !headless)
                PostMessageW(window,WM_APP+1,next,track);
        }
    }
    for(unsigned i=0;i<mix.n;){
        Voice *v=mix.fx+i;
        unsigned k=0;
        while(k<BLOCK_FRAMES&&v->cursor<0.){v->cursor+=v->rate;k++;}
        for(;k<BLOCK_FRAMES&&v->cursor<v->clip.n-1;k++,v->cursor+=v->rate){
            int j=(int)v->cursor;
            float t=(float)(v->cursor-j),a=v->clip.p[j],b=v->clip.p[j+1],z=(a+(b-a)*t)*(1.f/32768.f);
            sound[k*2]+=z*v->left;sound[k*2+1]+=z*v->right;
        }
        if(v->cursor>=v->clip.n-1)*v=mix.fx[--mix.n];
        else i++;
    }
    for(unsigned i=0;i<BLOCK_FRAMES;i++){
        int duck=mix.duck_frames>0;
        if(duck)mix.duck_frames--;
        float target=duck?music*.48f:music;
        mix.music+=(target-mix.music)*(duck?.0009f:target==0?.0012f:.00013f);
        mix.sfx+=(effects-mix.sfx)*.004f;
        for(int c=0;c<2;c++){
            unsigned k=i*2+c;
            float v=sound[k]*mix.sfx+song[k]*mix.music;
            float d=fabsf(v)-.78f;
            if(d>0.f)v=copysignf(.78f+d/(1.f+d*4.7f),v);
            out[k]=(int16_t)(v*32767.f);
        }
    }
}
static DWORD WINAPI play_audio(LPVOID data){
    (void)data;
    WAVEFORMATEX format={WAVE_FORMAT_PCM,2,RATE,4*RATE,4,16,0};
    HWAVEOUT out;
    if(waveOutOpen(&out,WAVE_MAPPER,&format,(DWORD_PTR)radio.wake,0,CALLBACK_EVENT))return 0;
    WAVEHDR pages[AUDIO_PAGES]={0};
    int16_t samples[AUDIO_PAGES][2*BLOCK_FRAMES];
    int prepared=0;
    for(int j=0;j<AUDIO_PAGES;j++){
        WAVEHDR *p=pages+j;
        p->lpData=(char*)samples[j];p->dwBufferLength=sizeof samples[j];
        if(waveOutPrepareHeader(out,p,sizeof *p))goto close;
        prepared++;
    }
    InterlockedExchange(&radio.ready,1);
    int i=0;
    while(!read_atomic(&radio.stop)){
        WAVEHDR *p=pages+i;
        if(p->dwFlags&WHDR_INQUEUE){
            WaitForSingleObject(radio.wake,100);
            continue;
        }
        mixer(samples[i]);
        if(waveOutWrite(out,p,sizeof *p))break;
        i=(i+1)%AUDIO_PAGES;
    }
close:
    InterlockedExchange(&radio.ready,0);
    waveOutReset(out);
    for(int j=0;j<prepared;j++)waveOutUnprepareHeader(out,pages+j,sizeof(WAVEHDR));
    waveOutClose(out);
    return 0;
}
static void audio_update(void){
    static int previous=-1,selected=-1;
    int config=settings.music|(settings.sfx<<7)|((input.asleep||input.minimized)<<14)|
               (settings.muted<<15)|(settings.shuffle<<16);
    if(config!=previous){
        InterlockedExchange(&radio.config,config);previous=config;
    }
    if(selected!=settings.track){
        InterlockedExchange(&radio.song,settings.track);
        selected=settings.track;
    }
}
static void audio_start(void){
    mix_init();
    audio_update();
    radio.wake=CreateEventW(NULL,FALSE,FALSE,NULL);
    if(radio.wake)radio.thread=CreateThread(NULL,0,play_audio,NULL,0,NULL);
}
static void audio_stop(void){
    if(radio.thread){
        InterlockedExchange(&radio.stop,1);SetEvent(radio.wake);
        WaitForSingleObject(radio.thread,INFINITE);CloseHandle(radio.thread);
        radio.thread=NULL;
    }
    if(radio.wake)CloseHandle(radio.wake);
}
#endif
