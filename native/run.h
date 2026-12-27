// Native end-to-end harness. Every sample goes through the game loop,
// an actual swap chain, Present(0) and a fence drain at the end of the run.
#include "input-test.h"
#include "bounds-test.h"
#include "audio-test.h"
#include "replay.h"
static void render_game(double dt){
    play_ball_data(dt);
    camera(dt);
    frame_projection();
    pose_cue();
    draw_match();
    if(draw_hud)compose_interface();
    resolve_screen(0);
    if(draw_hud)submit_interface();
}
enum Scenario {PRECISE,FOLLOW,FREE,LOW,MAP,ROLL,SKILL,STADIUM,HOME,CURVE,CHALKING,SETUP,N_TESTS};
static const char *cases[]={"steady","aim","orbit","low","map","roll","skill","pull","menu","curve","chalk","place"};
static void prepare(int scene,int sn){
    discard_prediction();
    new_match(scene==HOME?-1:scene==SETUP||sn?SNOOKER:scene==SKILL?ARCADE:CLASSIC);
    if(play.phase==PLACING && scene!=SETUP)start_aim();
    play.anchor=scene!=FOLLOW;
    if(scene==LOW)low_camera();
    if(scene==MAP)play.top=1;
    if(scene==CURVE){play.stick.elev=.5;tip_offset(.8,-.23);}
    if(scene==CHALKING){play.game.chalk=.5;chalk_cue();}
    if(scene==SKILL)choose_skill(1);
    if(scene==STADIUM)settings.view=PULL_BACK;
    else settings.view=HOLD;
}
static void act(int scene,double t,double dt){
    if(scene==PRECISE||scene==FOLLOW||scene==LOW||scene==MAP)
        aim_delta((scene==MAP?.48:.023)*sin(t*2.7)-play.stick.a+play.anchor_yaw);
    if(scene==FREE)play.orbit=.74*sin(t*1.7);
    if((scene==ROLL||scene==SKILL||scene==STADIUM) && play.phase==AIMING && play.game.opening)shoot_now();
    next_state(dt);
    render_game(dt);
}
static int compare_time(const void *a,const void *b){
    double x=*(const double *)a,y=*(const double *)b;
    return (x>y)-(x<y);
}
static void photograph(int scene,int sn,const wchar_t *tag){
    wchar_t name[96];
    swprintf(name,COUNT(name),L"work/native/%ls%ls%hs.bmp",tag,sn?L"sn-":L"",cases[scene]);
    capture_screen(name);
}
static int record_pacing;
typedef struct {unsigned phase,age,baked,calls,upload;} Pace;
static void report_pacing(const char *scene,const Pace *frames,unsigned n,double dt,const double *cpu){
    const uint64_t *times=cadence_read(n);
    log_line("cadence %s: frame sim_ms gpu_us cpu_ms phase age baked calls upload",scene);
    for(unsigned i=0;i<n;i++){
        const Pace p=frames[i];
        double gpu=(times[2*i+1]-times[2*i])*1e6/timer_frequency;
        log_line("step %u %.3f %.3f %.4f %u %u %u %u %u",i,(i+1)*dt*1000.,gpu,cpu[i],p.phase,p.age,p.baked,p.calls,p.upload);
    }
    cadence_release();
}
static void benchmark(int scene,int sn,int profile,double seconds,unsigned fixed){
    prepare(scene,sn);
    double start=now(),prev=start;
    do{
        double t=now();
        if(scene==STADIUM||scene==ROLL||scene==SKILL)render_game(0.);
        else act(scene,t-start,t-prev);
        prev=t;
        finish_screen();
    }while(now()-start<.56 && poll_window());
    // Fixed runs cover the same camera path and simulation steps on both
    // builds, regardless of the wall-clock frame rate or boost clocks.
    if(fixed){
        prepare(scene,sn);
        // Recreate a settled aiming view for the per-frame stroke trace.
        // A previous benchmark may have left a bare table in the cache.
        if(record_pacing && (scene==ROLL || scene==SKILL || scene==STADIUM)){
            cache.age=cache.valid=cache.track=0;
            memset(cache.pose,0,sizeof cache.pose);
            for(int i=0;i<4;i++){render_game(0.);finish_screen();}
        }
        render_game(0.);
        finish_screen();
    }
    drain();
    if(profile)profile_begin();
    Pace *trace=NULL;
    if(record_pacing){
        trace=allocate(sizeof(*trace)*fixed);
        cadence_begin(fixed);
    }
    cache.hits=cache.misses=0;
    static double ms[250000];
    start=prev=now();
    unsigned n=0,over=0,best=0,k=0;
    double gap=0.;
    do{
        double t=now();
        if(fixed)act(scene,seconds*(n+1)/fixed,seconds/fixed);
        else act(scene,t-start,limit(t-prev,0.,.1));
        prev=t;
        if(trace){
            cadence_stamp();
            trace[n]=(Pace){play.phase,cache.age,cache.baked_bodies,calls,uploaded_bytes};
        }
        finish_screen();
        double end=now();
        ms[n++]=1000.*(end-start)-gap;
        gap=1000.*(end-start);
        over+=ms[n-1]>1.;
        if(gap>=(k+1)*1000.){
            unsigned count=n;
            static unsigned at;
            if(!k)at=0;
            if(count-at>best)best=count-at;
            at=count;k++;
        }
    }while(n<COUNT(ms) && (fixed?n<fixed:profile?n<PROFILE_FRAMES:gap<seconds*1000.) && poll_window());
    drain();
    double elapsed=now()-start;
    if(trace){
        report_pacing(cases[scene],trace,n,seconds/fixed,ms);
        free(trace);
    }
    qsort(ms,n,sizeof *ms,compare_time);
    log_line("bench %-4s %-7s %6.1f fps | %u in %.4fs | ms p50 %.3f p95 %.3f p99 %.3f | >1ms %.2f%% | best1s %u | reuse %u/%u",
        sn?"sn":"pool",cases[scene],n/elapsed,n,elapsed,ms[n/2],ms[95*n/100],ms[99*n/100],over*100./n,best,cache.hits,n);
    if(profile)profile_end();
}
static int listed(const wchar_t *p,const char *value){
    if(!p)return 1;
    for(;*p && *p!=L' ';){
        const wchar_t *a=p;
        while(*p && *p!=L','&&*p!=L' ')p++;
        if(p-a==(ptrdiff_t)strlen(value)){
            const char *s=value;
            while(a<p && *a==(wchar_t)*s){a++;s++;}
            if(a==p)return 1;
        }
        if(*p==L',')p++;
    }
    return 0;
}
static void tests(LPWSTR args,double start){
    int profile=wcsstr(args,L"--profile")!=NULL,bench=wcsstr(args,L"--bench")!=NULL;
    int counters=wcsstr(args,L"--counts")!=NULL;
    if(counters && (profile||bench))fatal("Run counters independently of timing");
    const wchar_t *duration=wcsstr(args,L"--seconds="),*scenes=wcsstr(args,L"--scenes=");
    double length=duration?limit(wcstod(duration+10,NULL),.25,90.):3.3;
    const wchar_t *trace=wcsstr(args,L"--frames=");
    unsigned fixed=trace?wcstoul(trace+9,NULL,10):0;
    record_pacing=wcsstr(args,L"--cadence")!=NULL;
    if(record_pacing && (!bench || !fixed || fixed>16384 || profile))fatal("Use --cadence with --bench and 1..16384 fixed frames");
    if(trace && (!fixed || fixed>250000 || length/fixed>.1 || (profile && fixed!=PROFILE_FRAMES)))
        fatal("Invalid frame count or fixed interval");
    if(trace)log_line("Fixed trace: %u frames, %.6f seconds of game time",fixed,length);
    int sn=wcsstr(args,L"--sn")!=NULL;
    log_line("%s kernel, frustum=%d cache=%d sync=0 tear=%d",kernel.name,use_frustum,cache.ready,allow_tearing);
    for(int i=0;i<N_TESTS;i++){
        if(!listed(scenes?scenes+9:NULL,cases[i]))continue;
        if(!scenes && ((bench&&i>HOME)||(profile&&i!=FREE)))continue;
        prepare(i,sn);
        render_game(0.);
        finish_screen();
        int examine=wcsstr(args,L"--compare")!=NULL;
        double t=0.;
        if(counters){
            counters_start();
            for(int k=0;k<COUNTER_FRAMES;k++){
                double dt=1./30.;
                act(i,(k+1)*dt,dt);
                counters_close();
                finish_screen();
            }
            counters_finish(cases[i]);
            continue;
        }
        int frames=(i==SKILL||i==ROLL||i==STADIUM||i==CHALKING)?47:6;
        double step=examine?.001:1./75.;
        if(examine){
            t=(i==SKILL || i==STADIUM || i==ROLL)?.56:i==CHALKING?.312:.24;
            if(i==ROLL||i==STADIUM||i==SKILL)shoot_now();
            for(int k=0;k<16;k++){act(i,t*(k+1)/16,t/16);finish_screen();}
            frames=35;
        }
        for(int j=0;j<frames;j++){
            t+=step;
            act(i,t,step);
            if(j+1<frames)finish_screen();
            else photograph(i,sn,examine?(temporal?L"taa-":L"ref-"):L"");
        }
        if(!bench&&!profile)log_line("frame %-7s %u calls %u tris %u instances %u upload in %.3f sec",cases[i],calls,triangles,visible_count,uploaded_bytes,now()-start);
        if(bench || profile)benchmark(i,sn,profile,length,fixed);
    }
}
static void run(LPWSTR args,double start){
    if(headless && wcsstr(args,L"--bounds-test")){test_bounds();return;}
    if(headless && wcsstr(args,L"--audio-test")){test_audio(args);return;}
    kernel=select_kernel(wcsstr(args,L"--sse2")?1:2);
    use_frustum=!wcsstr(args,L"--all");
    cache.enabled=!wcsstr(args,L"--uncached")&&!wcsstr(args,L"--profile");
    cache.request_pages=wcsstr(args,L"--paged")!=NULL;
    cache.skip_underlay=headless && wcsstr(args,L"--no-underlay")!=NULL;
    const wchar_t *budget=headless?wcsstr(args,L"--cache-mib="):NULL;
    cache.ceiling=budget?(uint64_t)wcstoul(budget+12,NULL,10)<<20:UINT64_MAX;
    if(headless)diagnostic_rate=wcsstr(args,L"--vrs2")?2:wcsstr(args,L"--vrs1")?1:0;
    if(wcsstr(args,L"--msaa"))coverage=4;
    if(wcsstr(args,L"--native"))samples=1;
    temporal=wcsstr(args,L"--taa")!=NULL;
    if(temporal){scene_hdr=DXGI_FORMAT_R16G16B16A16_FLOAT;samples=2;coverage=1;}
    if(wcsstr(args,L"--rgb"))scene_hdr=DXGI_FORMAT_R11G11B10_FLOAT;
    keep_backbuffers=cache.enabled && coverage==1 && !wcsstr(args,L"--full-resolve");
    detailed=wcsstr(args,L"--detailed")!=NULL;
    no_pre=wcsstr(args,L"--nopre")!=NULL;
    method=wcsstr(args,L"--quad")?1:wcsstr(args,L"--cross")?2:0;
    serial_start=wcsstr(args,L"--serial")!=NULL;
    if(!serial_start)begin_pictures(draw_hud);
    if(draw_hud)begin_letters();
    render_init();
    if(draw_hud)interface_init();
    end_pictures();
    log_line("Ready in %.2f ms",(now()-start)*1000.);
    predictions_init();
    if(headless && wcsstr(args,L"--startup")){
        first_local(args);
        drain();
        log_line("First present in %.2f ms",(now()-start)*1000.);
    }else if(headless && wcsstr(args,L"--input-test"))test_input();
    else if(headless && wcsstr(args,L"--replay"))replay_input(args);
    else if(headless)tests(args,start);
    else play_local(args);
    drain();
    if(cache.paged)log_line("Page usage: %u peak, %u overflows, %u needed",cache.pages.peak,cache.pages.overflow,
        cache.pages.overflow?cache.pages.demand:cache.pages.peak);
    predictions_stop();
}
