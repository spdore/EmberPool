#ifndef EMBER_LIVE_H
#define EMBER_LIVE_H
#include "hud.h"

// Messages feed an explicit per-session control state. No global key polling.
static void render_game(double dt);
static void audio_start(void);
static void audio_update(void);
static void audio_stop(void);
static struct {
    int active,dirty,asleep,minimized,drag,moved,button,leave;
    double x,y,sx,sy,horiz_time,target;
    int hit_target,relative;
    uint8_t key[256];
    RECT previous;
} input;
enum {AIM_DRAG=1000,CAMERA_DRAG,POSITION_DRAG};
static void stop_drag(void){
    input.drag=input.button=input.moved=0;
    if(!headless && GetCapture()==window)ReleaseCapture();
}
static void cancel_controls(void){
    memset(input.key,0,sizeof input.key);
    input.horiz_time=0.;
    play.charge=0;
    stop_drag();
}
static void set_pause(int visible){
    cancel_controls();
    panel=visible;
    shortcuts=0;
    ui.buttons=0;
    input.dirty=1;
}
static void start_local(int mode){
    cancel_controls();
    discard_prediction();
    new_match(mode);
    clean_view=0;
    ui.buttons=0;
    input.dirty=1;
}
static void toggle_window(void){
    if(headless)return;
    cancel_controls();
    MONITORINFO info={.cbSize=sizeof info};
    GetMonitorInfoW(MonitorFromWindow(window,MONITOR_DEFAULTTONEAREST),&info);
    settings.fullscreen^=1;
    RECT r;
    if(settings.fullscreen){
        GetWindowRect(window,&input.previous);
        r=info.rcMonitor;
        SetWindowLongPtrW(window,GWL_STYLE,WS_POPUP|WS_VISIBLE);
    }else{
        r=input.previous;
        if(!r.right || !IntersectRect(&(RECT){0},&r,&info.rcWork)){
            r=info.rcWork;
            InflateRect(&r,-(r.right-r.left)/10,-(r.bottom-r.top)/10);
        }
        SetWindowLongPtrW(window,GWL_STYLE,WS_OVERLAPPEDWINDOW|WS_VISIBLE);
    }
    SetWindowPos(window,NULL,r.left,r.top,r.right-r.left,r.bottom-r.top,
                 SWP_NOOWNERZORDER|SWP_NOZORDER|SWP_FRAMECHANGED);
}
static void fire(void){
    if(play.phase==AIMING && !panel && play.time-play.last_chalk>=1.2)shoot_now();
}
static void change_power(double p){play.stick.p=limit(p,.03,1.);play.preview_dirty=1;}
static void change_elevation(double a){play.stick.elev=limit(a,0.,ANGLE_LIMIT);play.preview_dirty=1;}
static int precise_aim(void){return play.fine || input.key[VK_SHIFT];}
static void turn(double degrees){aim_delta(degrees*PI/180.*(precise_aim()?1./60.:1.));}
static void go(int action){
    if(action<=BLOCK)return;
    if(action!=FIRE)sound_event(CLICK,.5,0.);
    input.dirty=1;
    switch(action){
    case START_POOL:case START_SKILL:case START_SN:start_local(action-START_POOL);break;
    case OPTIONS:set_pause(1);break;
    case QUIT:running=0;break;
    case RESUME:set_pause(0);break;
    case AGAIN:start_local(play.game.mode);break;
    case HOME_SCREEN:start_local(-1);break;
    case VIEW_MODE:
        settings.view=(settings.view+1)%3;
        if(play.phase==STROKING||play.phase==ROLLING)shot_lens();
        if(!panel)tip_message(camera_names[settings.view]);
        break;
    case GUIDE:settings.guide^=1;break;
    case LOCK_ON:
        play.anchor=settings.stable^=1;play.anchor_yaw=play.stick.a;
        if(!panel)tip_message(play.anchor?L"瞄准机位已锁定":L"镜头跟随瞄准方向");
        break;
    case PATHS:
        play.paths^=1;discard_prediction();break;
    case SOUND:settings.muted^=1;break;
    case BACKTRACK:case SKIP_TRACK:
        settings.track=(settings.track+(int)COUNT(setlist)+(action==SKIP_TRACK?1:-1))%(int)COUNT(setlist);
        settings.muted=0;break;
    case RANDOMIZE:settings.shuffle^=1;break;
    case FULLSCREEN:toggle_window();break;
    case TOP:
        if(play.phase!=PLACING){stop_drag();play.top^=1;play.snap=1;}break;
    case LOW_CAM:stop_drag();low_camera();break;
    case RESET:
        stop_drag();play.top=0;reset_lens();break;
    case CHALK_UP:chalk_cue();break;
    case FINE:play.fine^=1;break;
    case FINE_ON:play.fine=1;break;
    case FINE_OFF:play.fine=0;break;
    case HELP:shortcuts^=1;break;
    case FIRE:if(!play.charge)fire();break;
    case CONFIRM:
        if(play.phase==PLACING){
            const Match *g=&play.game;
            if(valid_point(g,g->pos.x[0],g->pos.z[0],0,g->hand)){
                start_aim();play.snap=1;
            }else tip_message(L"请先放置母球");
        }
        break;
    case SKILL_ONE:case SKILL_TWO:case SKILL_THREE:case SKILL_FOUR:
        choose_skill(action-SKILL_ONE+1);break;
    }
}
static void press_key(unsigned key,int down){
    if(key>=COUNT(input.key) || input.key[key]==down)return;
    input.key[key]=down;
    if(!down){
        if(key==VK_SPACE && play.charge){
            play.charge=0;
            if(play.phase==AIMING&&!panel)fire();
        }
        if(key==VK_LEFT||key==VK_RIGHT)input.horiz_time=0.;
        return;
    }
    if(key==VK_F11){go(FULLSCREEN);return;}
    if(key==VK_F3 || (key=='P' && !input.key[VK_CONTROL] && !input.key[VK_MENU])){
        show_fps^=1;input.dirty=1;return;
    }
    if(key==VK_ESCAPE){
        if(play.phase==FINISHED)go(HOME_SCREEN);
        else go(panel?RESUME:OPTIONS);
        return;
    }
    if(panel){
        if(key==VK_RETURN)go(RESUME);
        return;
    }
    if(key>=VK_NUMPAD1 && key<=VK_NUMPAD4)key=key-VK_NUMPAD1+'1';
    if(play.phase==MENU){
        if(key>='1'&&key<='3')go(START_POOL+key-'1');
        if(key==VK_RETURN)go(START_POOL);
        return;
    }
    if(play.phase==FINISHED){
        if(key==VK_RETURN)go(AGAIN);
        return;
    }
    if(key==VK_TAB){clean_view^=1;ui.buttons=0;input.dirty=1;return;}
    if(key=='V')go(TOP);
    if(key=='R')go(RESET);
    if(key=='B')go(VIEW_MODE);
    if(play.phase==PLACING){if(key==VK_RETURN)go(CONFIRM);return;}
    if(play.phase!=AIMING)return;
    switch(key){
    case 'L':go(LOCK_ON);break;
    case 'F':go(FINE);break;
    case 'H':go(LOW_CAM);break;
    case 'G':go(PATHS);break;
    case 'C':go(CHALK_UP);break;
    case 'X':tip_offset(0.,0.);change_elevation(0.);break;
    case '1':case '2':case '3':case '4':go(SKILL_ONE+key-'1');break;
    case VK_RETURN:go(FIRE);break;
    case VK_LEFT:case VK_RIGHT:
        input.horiz_time=0.;
        turn(key==VK_RIGHT?.15:-.15);break;
    case VK_SPACE:
        if(play.time-play.last_chalk>=1.2){
            play.charge=1;play.charge_at=play.time;change_power(.03);
        }
        break;
    }
}
static void continuous_controls(double dt){
    if(panel||play.phase!=AIMING)return;
    uint8_t *k=input.key;
    int dx=k[VK_RIGHT]-k[VK_LEFT],power=k[VK_UP]-k[VK_DOWN],sx=k['D']-k['A'],sy=k['W']-k['S'],e=k['E']-k['Q'];
    if(dx){
        input.horiz_time+=dt;
        if(input.horiz_time>.23)turn(dx*fmin(dt,input.horiz_time-.23)*32.);
    }
    if(power && !play.charge)change_power(play.stick.p+power*dt*.43);
    if(sx||sy)tip_offset(play.stick.side+sx*dt*1.1,play.stick.high+sy*dt*1.1);
    if(e)change_elevation(play.stick.elev+e*dt*.76);
}
static void locate(double px,double py){
    ui.mx=px/ui.scale;
    ui.my=py/ui.scale;
    input.dirty=1;
}
static void move_control(double px,double py){
    locate(px,py);
    if(!input.drag)return;
    double dx=(px-input.x)/ui.scale,dy=(py-input.y)/ui.scale;
    if(!input.moved){
        double distance=distance2(px-input.sx,py-input.sy);
        input.moved=input.drag==DIAL?distance>0.:distance>square(2.*ui.scale);
        // Keep the press origin until the click threshold is crossed.
        // Dropping the initial deltas made slow drags depend on mouse Hz.
        if(input.drag==AIM_DRAG && !input.moved)return;
    }
    switch(input.drag){
    case SPIN:{
        double r=spin_box.w*.5;
        tip_offset((ui.mx-spin_box.x-r)/(.70*r),(spin_box.y+r-ui.my)/(.70*r));break;
    }
    case ELEVATION:
        change_elevation(atan2(angle_box.y+.9*angle_box.h-ui.my,
                               angle_box.x+.763*angle_box.w-ui.mx));break;
    case FORCE:if(!play.charge)change_power(.03+.97*(ui.mx-force_box.x)/force_box.w);break;
    case FX_LEVEL:case MUSIC_LEVEL:{
        int row=input.drag==MUSIC_LEVEL;
        Box b=volume_box[row];
        int p=(int)round(limit((ui.mx-b.x)/b.w,0.,1.)*100.);
        if(row){settings.music=p;settings.muted=0;}else settings.sfx=p;
        break;
    }
    case POSITION_DRAG:{
        Match *g=&play.game;
        Point2 p=map_location(px,py);
        if(play.phase==PLACING && valid_point(g,p.x,p.z,0,g->hand)){
            move_ball(g,0,p.x,p.z);
            play.banner=NULL;
        }else if(!input.moved)tip_message(L"这里不能放置母球");
        break;
    }
    case AIM_DRAG:case DIAL:
        if(play.phase!=AIMING||!input.moved)break;
        if(precise_aim())input.relative=1;
        if(!input.relative){
            double a;
            if(point_aim(px,py,0,&a))aim_at(a);
        }else turn(dx*(input.drag==DIAL?.038:.12));
        break;
    case CAMERA_DRAG:
        if(overhead()){
            Point2 a=map_location(input.x,input.y),b=map_location(px,py);
            play.map_x+=a.x-b.x;play.map_z+=a.z-b.z;limit_map();
        }else if(play.phase==AIMING){
            play.low=0;
            play.orbit+=dx*.004;
            play.pitch=limit(play.pitch+dy*.0032,.065,1.47);
        }else{
            if(play.hold){
                play.watch_yaw=play.pose.yaw;
                play.watch_pitch=play.pose.pitch;
                play.hold=0;
            }
            play.watch_yaw+=dx*.004;
            play.watch_pitch=limit(play.watch_pitch+dy*.0032,.19,1.51);
        }
        break;
    }
    input.x=px;input.y=py;
}
static void press_pointer(int button,int down,double px,double py){
    locate(px,py);
    if(!down){
        if(button!=input.button)return;
        move_control(px,py);
        int d=input.drag,click=!input.moved;
        stop_drag();
        if(d==AIM_DRAG && click && !panel && !play.charge && play.phase==AIMING && input.hit_target)
            aim_at(input.target);
        return;
    }
    if(input.drag)return;
    int hit=action_at(ui.mx,ui.my);
    if(button==1 && hit){
        if(hit!=DIAL && hit!=SPIN && hit!=ELEVATION && hit!=FORCE && hit!=FX_LEVEL && hit!=MUSIC_LEVEL){
            go(hit);return;
        }
        input.drag=hit;
    }else if(!panel && play.phase!=MENU && play.phase!=FINISHED){
        if(button==2)input.drag=CAMERA_DRAG;
        else if(play.phase==PLACING)input.drag=POSITION_DRAG;
        else if(play.phase==AIMING)input.drag=AIM_DRAG;
    }
    if(!input.drag)return;
    input.relative=input.drag==DIAL || !overhead();
    input.hit_target=input.drag==AIM_DRAG && !play.charge && point_aim(px,py,1,&input.target);
    input.x=input.sx=px;input.y=input.sy=py;input.moved=0;
    input.button=button;
    if(!headless)SetCapture(window);
    move_control(px,py);
}
static void wheel(double x,double y,double d){
    locate(x,y);
    if(panel || play.phase==MENU || play.phase==FINISHED)return;
    int hit=action_at(ui.mx,ui.my);
    if(hit==DIAL)turn(.15*d);
    else if(hit==FORCE)change_power(play.stick.p+d*.03);
    else if(hit==ELEVATION)change_elevation(play.stick.elev+d*PI/180.);
    else zoom_at(x,y,d);
}
static LRESULT CALLBACK window_proc(HWND w,UINT m,WPARAM key,LPARAM p){
    switch(m){
    case WM_CLOSE:running=0;return 0;
    case WM_ERASEBKGND:return 1;
    case WM_SIZE:
        input.minimized=key==SIZE_MINIMIZED;
        if(!input.minimized && LOWORD(p) && HIWORD(p) && (screen_w!=LOWORD(p)||screen_h!=HIWORD(p))){
            screen_w=LOWORD(p);screen_h=HIWORD(p);
            layout();dirty_resize=1;input.dirty=1;ui.buttons=0;
        }
        return 0;
    case WM_GETMINMAXINFO:{
        MINMAXINFO *q=(MINMAXINFO*)p;
        q->ptMinTrackSize=(POINT){800,534};return 0;
    }
    case WM_DPICHANGED:
        if(!settings.fullscreen){
            const RECT *r=(const RECT*)p;
            SetWindowPos(w,NULL,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOZORDER|SWP_NOACTIVATE);
        }
        return 0;
    }
    if(!input.active)return DefWindowProcW(w,m,key,p);
    switch(m){
    case WM_APP+1:
        if(settings.track==(int)p && key<COUNT(setlist)){settings.track=(int)key;input.dirty=1;}
        return 0;
    case WM_KILLFOCUS:
        input.asleep=1;cancel_controls();
        if(play.phase!=MENU && play.phase!=FINISHED)set_pause(1);
        return 0;
    case WM_SETFOCUS:input.asleep=0;input.dirty=1;return 0;
    case WM_PAINT:input.dirty=1;break;
    case WM_CAPTURECHANGED:input.drag=input.button=0;return 0;
    case WM_CANCELMODE:cancel_controls();return 0;
    case WM_KEYDOWN:case WM_KEYUP:
        if(m==WM_KEYUP || !(p&(1u<<30)))press_key((unsigned)key,m==WM_KEYDOWN);
        return 0;
    case WM_MOUSEMOVE:
        if(!input.leave && !headless){
            TRACKMOUSEEVENT track={sizeof track,TME_LEAVE,w,0};
            input.leave=TrackMouseEvent(&track);
        }
        move_control(GET_X_LPARAM(p),GET_Y_LPARAM(p));return 0;
    case WM_MOUSELEAVE:input.leave=0;locate(-100.,-100.);return 0;
    case WM_LBUTTONDOWN:case WM_LBUTTONUP:case WM_RBUTTONDOWN:case WM_RBUTTONUP:
        press_pointer((m==WM_RBUTTONDOWN||m==WM_RBUTTONUP)?2:1,
                      m==WM_LBUTTONDOWN||m==WM_RBUTTONDOWN,GET_X_LPARAM(p),GET_Y_LPARAM(p));return 0;
    case WM_MOUSEWHEEL:{
        POINT q={GET_X_LPARAM(p),GET_Y_LPARAM(p)};ScreenToClient(w,&q);
        wheel(q.x,q.y,GET_WHEEL_DELTA_WPARAM(key)/(double)WHEEL_DELTA);return 0;
    }}
    return DefWindowProcW(w,m,key,p);
}
static void next_local(double dt){
    if(dirty_resize)resize_targets();
    continuous_controls(dt);
    enum Stage before=play.phase;
    next_state(dt);
    if(play.phase!=before)cancel_controls();
    render_game(panel?0.:dt);
    input.dirty=0;
}
static void first_local(LPWSTR args){
    layout();
    locate(-100,-100);
    start_local(wcsstr(args,L"--sn")?SNOOKER:wcsstr(args,L"--skill")?ARCADE:wcsstr(args,L"--eight")?CLASSIC:-1);
    show_fps=wcsstr(args,L"--fps")!=NULL;
    next_local(0.);finish_screen();
}
// One fence per actual screen render. A page cannot be reused until its
// previous submission completes. Ignore unrelated fence signals (resize,
// texture upload, drain) and carry unfinished frames into the next sample.
typedef struct {
    uint64_t ticket[IN_FLIGHT];
    unsigned frames;
} FrameMeter;
static unsigned retire_frames(FrameMeter *meter,uint64_t done){
    unsigned pending=0;
    for(unsigned i=0;i<IN_FLIGHT;i++)pending+=meter->ticket[i]>done;
    unsigned complete=meter->frames-pending;
    meter->frames=pending;
    return complete;
}
static void play_local(LPWSTR args){
    first_local(args);
    input.active=1;
    ShowWindow(window,SW_SHOW);
    UpdateWindow(window);
    audio_start();
    double t0=now(),prev=t0;
    FrameMeter meter={0};
    while(poll_window()){
        audio_update();
        if(input.asleep || input.minimized || ((panel||play.phase==FINISHED) && !input.dirty)){
            WaitMessage();
            t0=prev=now();meter=(FrameMeter){0};continue;
        }
        double t=now(),dt=limit(t-prev,0.,.1);
        prev=t;
        next_local(dt);
        finish_screen();
        meter.ticket[page-pages]=page->ticket;
        meter.frames++;
        if(t-t0>=.6){
            uint64_t done=INV(fence,GetCompletedValue);
            if(done==UINT64_MAX)fatal("Device removed 0x%08lx",(unsigned long)DEV(GetDeviceRemovedReason));
            double end=now();
            fps=retire_frames(&meter,done)/(end-t0);
            t0=end;
        }
    }
    input.active=0;
    audio_stop();
}
#endif
