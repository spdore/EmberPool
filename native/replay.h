#ifndef EMBER_REPLAY_H
#define EMBER_REPLAY_H
// Deterministic input replay. For each step the normal swap cycle runs,
// including frames where part of the screen was last drawn two presents ago.
// --at=K replays to one suspect frame and writes only that image.
enum { REPLAY_FRAMES=224 };
// Four settled cameras. Each shot starts with several frames of aiming.
// The first one also clears the depth target during a real chalk action.
static void replay_stroke(unsigned i,int sn){
    unsigned view=i/56,step=i%56;
    if(!step){
        start_local(sn?SNOOKER:(view==1?ARCADE:CLASSIC));
        if(play.phase==PLACING)start_aim();
        if(view==1)go(TOP);
        if(view==2)go(LOW_CAM);
        if(view==3){
            play.orbit=.93;
            zoom_at(.5*screen_w,.5*screen_h,12.);
        }
        play.snap=1;
        change_power(.95);
    }
    if(!view && step==5){play.game.chalk=.5;go(CHALK_UP);}
    if(!sn && view==1 && step==9)go(SKILL_ONE);
    if(step==22){
        log_line("Underlay view %u: %zu of %zu bytes, %u regions, %u extra bytes",
            view,cache.patch_bytes,static_size-static_len,cache.saved,cache.spill?cache.spare:0);
        fire();
    }
    next_local(step<22?.08:.037);
    if(step==33 && play.phase!=ROLLING)fatal("Stroke did not start");
}
static int occupied(const TileMask a){
    int n=0;
    for(int j=0;j<cache.rows;j++)for(int k=0;k<ROW_WORDS;k++)n+=__builtin_popcountll(a[j][k]);
    return n;
}
static void replay_input(LPWSTR args){
    int sn=wcsstr(args,L"--sn")!=NULL;
    int grid=wcsstr(args,L"--strokes")!=NULL;
    const wchar_t *at=wcsstr(args,L"--at=");
    unsigned wanted=at?(unsigned)wcstoul(at+5,NULL,10):REPLAY_FRAMES;
    if(at && wanted>=REPLAY_FRAMES)fatal("Replay frame out of range");
    layout();
    locate(-100,-100);
    start_local(sn?SNOOKER:ARCADE);
    if(play.phase==PLACING)start_aim();
    double line=play.stick.a;
    for(unsigned i=0;i<REPLAY_FRAMES;i++){
        unsigned previous=cache.pages.overflow;
        if(!grid && i<80){
            if(i<32)aim_delta(line+.022*sin(.5*i)-play.stick.a);
            if(i>=32&&i<46)change_power(.03+.06*(i-32));
            if(i>=46&&i<59)tip_offset(.95*sin(i),.42*cos(i));
            if(i>=59&&i<72)change_elevation(ANGLE_LIMIT*(i-59)/13.);
            if(i%6==1 && ui.buttons){
                Box b=ui.hit[(i/6)%ui.buttons].rect;
                locate((b.x+.5*b.w)*ui.scale,(b.y+.5*b.h)*ui.scale);
            }else if(i%6==4)locate(-100,-100);
        }
        if(!grid)switch(i){
        case 2:case 8:case 27:case 65:case 138:case 145:go(TOP);break;
        case 12:go(LOW_CAM);break;
        case 19:go(RESET);break;
        case 21:go(CHALK_UP);break;
        case 32:case 39:case 130:case 135:clean_view^=1;break;
        case 42:case 107:case 164:case 170:set_pause(1);break;
        case 44:case 111:case 167:case 173:set_pause(0);break;
        case 51:case 76:case 120:case 157:show_fps^=1;break;
        case 57:case 93:settings.guide^=1;break;
        case 68:case 71:go(FINE);break;
        case 73:go(RESET);break;
        case 78:
            tip_offset(0.,0.);
            change_elevation(0.);
            change_power(.94);
            aim_delta(line-play.stick.a);
            if(!sn)go(SKILL_ONE);
            break;
        case 80:fire();break;
        case 180:
            start_local(sn?SNOOKER:CLASSIC);
            if(play.phase==PLACING)start_aim();
            play.snap=1;
            zoom_at(screen_w*.5,screen_h*.5,5.);
            break;
        case 188:go(TOP);break;
        case 191:case 204:zoom_at(screen_w*.32,screen_h*.45,5.);break;
        case 209:go(RESET);break;
        case 216:go(LOW_CAM);break;
        }
        if(grid)replay_stroke(i,sn);
        else {
            if(i>=181 && i<209)aim_delta(.009);
            if(i>=210 && i<216)play.orbit+=.41;
            fps=(i%13==1)?99.:1102.;
            next_local(i<80?.053:.036);
            if(i==100 && play.phase!=ROLLING)fatal("Expected a live shot");
        }
        if(cache.paged && cache.pages.overflow!=previous && wcsstr(args,L"--trace-pages")){
            log_line("Needs %u: %d + layers %d shadow %d pulse %d powder %d path %d tip %d %d %d",
                i,occupied(cache.required),occupied(cache.foreground),occupied(cache.shadow),effects.pulse,
                effects.clear,guides.main.n,effects.cue,(int)(1000.*play.pitch),(int)(1000.*play.zoom));
        }
        if(i==wanted){capture_screen(L"work/native/replay.bmp");return;}
        if(at)finish_screen();
        else read_screen(NULL,i);
    }
    log_line("Replay passed: %u frames, %u reused",REPLAY_FRAMES,cache.hits);
    if(grid)log_line("Strokes: 4, restored from underlay: %u",cache.restored);
}
#endif
