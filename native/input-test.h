#ifndef EMBER_INPUT_TEST_H
#define EMBER_INPUT_TEST_H
// Exercise the real window handler on the hidden test window. Events stay in
// this process; no cursor warping, desktop input injection or audio device.
static unsigned checks;
#define EXPECT(expr) do { checks++; if(!(expr))fatal("Input check %u: %s (line %d)",checks,#expr,__LINE__); } while(0)
static void test_draw(double dt,const wchar_t *shot){
    next_local(dt);
    if(shot){
        wchar_t file[96];
        swprintf(file,COUNT(file),L"work/native/ui-%ls.bmp",shot);
        capture_screen(file);
    }else finish_screen();
}
static void test_frame(void){test_draw(.012,NULL);}
static void test_key(WPARAM key){
    window_proc(window,WM_KEYDOWN,key,0);
    window_proc(window,WM_KEYDOWN,key,1u<<30);
    window_proc(window,WM_KEYUP,key,0);
}
static void test_drag(double x,double y,double a,double b,int right){
    LPARAM p=MAKELPARAM((int)round(x*ui.scale),(int)round(y*ui.scale));
    LPARAM q=MAKELPARAM((int)round(a*ui.scale),(int)round(b*ui.scale));
    window_proc(window,right?WM_RBUTTONDOWN:WM_LBUTTONDOWN,0,p);
    window_proc(window,WM_MOUSEMOVE,0,q);
    window_proc(window,right?WM_RBUTTONUP:WM_LBUTTONUP,0,q);
}
static void test_button(int id){
    for(unsigned i=0;i<ui.buttons;i++)if(ui.hit[i].id==id){
        Box b=ui.hit[i].rect;
        double x=b.x+.5*b.w,y=b.y+.5*b.h;
        EXPECT(action_at(x,y)==id);
        test_drag(x,y,x,y,0);
        return;
    }
    fatal("Cannot find control %d",id);
}
static void test_camera_keys(void){
    test_key('B');EXPECT(settings.view==ACROSS && play.banner==camera_names[ACROSS]);
    test_key('B');EXPECT(settings.view==PULL_BACK);
    test_key('B');EXPECT(settings.view==HOLD);
    test_key(VK_NUMPAD4);EXPECT(play.stick.skill==4);
    test_key(VK_NUMPAD4);EXPECT(play.stick.skill==0);
    // A slow high-polling mouse must integrate the same total delta as
    // one coalesced event, down to the initial click threshold.
    const double x=screen_w*.5,y=screen_h*.42,a=play.stick.a;
    press_pointer(1,1,x,y);
    EXPECT(input.drag==AIM_DRAG);
    for(int k=1;k<=8;k++)move_control(x+k*.5*ui.scale,y);
    press_pointer(1,0,x+4.*ui.scale,y);
    EXPECT(fabs(play.stick.a-a-.48*PI/180.)<1.e-10);
    aim_at(a);
    press_pointer(1,1,x,y);
    move_control(x+4.*ui.scale,y);
    press_pointer(1,0,x,y);
    EXPECT(fabs(play.stick.a-a)<1.e-10);
    test_key('V');test_frame();
    const double mapx=screen_w*.65,mapy=screen_h*.56;
    press_pointer(1,1,mapx,mapy);
    EXPECT(input.hit_target);
    double target=input.target;
    press_pointer(1,0,mapx+.8*ui.scale,mapy);
    EXPECT(play.stick.a==target);
    aim_at(a);
    press_key(VK_SHIFT,1);
    press_pointer(1,1,mapx,mapy);
    move_control(mapx+4.*ui.scale,mapy);
    press_key(VK_SHIFT,0);
    press_pointer(1,0,mapx+5.*ui.scale,mapy);
    EXPECT(fabs(play.stick.a-a-(4./60.+1.)*.12*PI/180.)<1.e-10);
    aim_at(a);
    press_pointer(1,1,mapx,mapy);
    test_key('V');test_frame();
    press_pointer(1,0,mapx,mapy);
    EXPECT(play.stick.a==a && !input.drag && !overhead());
    test_key('R');test_frame();
    play.banner=NULL;
}
static void test_input(void){
    input.active=1;
    layout();locate(-100,-100);
    start_local(-1);test_draw(0.,L"title");
    EXPECT(play.phase==MENU);
    test_button(START_SKILL);
    test_frame();test_frame();
    test_draw(.012,L"skill");
    EXPECT(play.phase==AIMING && arcade(&play.game) && play.game.count==16);
    test_camera_keys();
    for(int i=1;i<=4;i++){
        test_key('0'+i);EXPECT(play.stick.skill==i);
        test_key('0'+i);EXPECT(!play.stick.skill);
    }
    test_button(SKILL_ONE);EXPECT(play.stick.skill==1);
    test_draw(.03,L"armed");
    test_key('F');EXPECT(play.fine);
    double a=play.stick.a;
    test_key(VK_RIGHT);EXPECT(fabs(play.stick.a-a-.0025*PI/180.)<1.e-8);
    test_key('F');
    press_key('W',1);press_key('D',1);press_key('E',1);
    for(int i=0;i<4;i++)test_draw(.08,NULL);
    EXPECT(play.stick.side>0. && play.stick.high>0. && play.stick.elev>0.);
    press_key('W',0);press_key('D',0);press_key('E',0);
    test_button(FORCE);EXPECT(fabs(play.stick.p-.515)<.01);
    test_button(FINE_ON);test_frame();EXPECT(play.fine);
    test_button(FINE_OFF);test_frame();EXPECT(!play.fine);
    test_key('X');EXPECT(!play.stick.side&&!play.stick.high&&!play.stick.elev);
    test_key('C');EXPECT(play.game.chalk==1. && play.game.uses[0]==2);
    test_key(VK_RETURN);EXPECT(play.phase==AIMING);
    for(int i=0;i<15;i++)test_draw(.09,NULL);
    test_drag(85,ui.h-90,140,ui.h-128,0);
    EXPECT(play.stick.side>0. && play.stick.high>0. && fabs(length2(play.stick.side,play.stick.high)-1.)<1.e-6);
    test_drag(angle_box.x+77,angle_box.y+63,angle_box.x+78,angle_box.y+13,0);
    EXPECT(play.stick.elev>.5);
    test_key('G');
    for(int i=0;i<160 && !sim.published.n;i++)test_frame();
    EXPECT(play.paths && sim.published.n && sim.published.n<=TRACE_CAPACITY);
    test_key('G');EXPECT(!sim.published.n);
    test_frame();
    test_key('X');test_key('V');test_frame();
    EXPECT(overhead() && lens.ortho);
    double x=screen_w*.42,y=screen_h*.58;
    Point2 q=map_location(x,y);
    wheel(x,y,2.);
    Point2 q2=map_location(x,y);
    EXPECT(play.map_zoom>1. && distance2(q.x-q2.x,q.z-q2.z)<1.e-12);
    test_drag(ui.w*.45,ui.h*.4,ui.w*.47,ui.h*.41,1);
    EXPECT(play.map_x!=0. && play.map_z!=0.);
    test_key('R');test_key('V');
    test_frame();test_frame();test_draw(.02,L"map");
    test_key(VK_TAB);test_frame();EXPECT(!ui.count && !ui.buttons);
    test_key(VK_TAB);test_frame();EXPECT(layers_used && ui.buttons);
    test_key('H');test_frame();EXPECT(play.low && !overhead());
    test_key('H');EXPECT(!play.low);
    test_key('L');EXPECT(!play.anchor);
    test_drag(ui.w*.44,ui.h*.4,ui.w*.55,ui.h*.47,1);
    EXPECT(play.orbit>.1 && play.pitch>.38);
    test_key('R');test_key('L');test_frame();
    EXPECT(play.anchor && !play.orbit);
    press_key(VK_SPACE,1);test_frame();
    EXPECT(play.charge);
    window_proc(window,WM_KILLFOCUS,0,0);
    press_key(VK_SPACE,0);EXPECT(panel&&!play.charge&&play.phase==AIMING);
    window_proc(window,WM_SETFOCUS,0,0);
    double t=play.time;
    test_draw(.05,L"pause");EXPECT(play.time==t);
    test_button(HELP);test_frame();EXPECT(shortcuts);
    test_button(HELP);test_frame();EXPECT(!shortcuts);
    test_button(GUIDE);EXPECT(!settings.guide);test_button(GUIDE);
    test_button(SKIP_TRACK);EXPECT(settings.track==1);
    test_button(BACKTRACK);EXPECT(settings.track==0);
    test_button(FX_LEVEL);EXPECT(settings.sfx==50);
    test_button(RESUME);test_frame();EXPECT(!panel);
    press_key(VK_SPACE,1);
    for(int i=0;i<15;i++)test_draw(.066,NULL);
    EXPECT(play.stick.p>.8 && play.stick.p<1.);
    press_key(VK_SPACE,0);
    EXPECT(play.phase==STROKING);
    for(int i=0;i<5;i++)test_draw(.06,NULL);
    EXPECT(play.phase==ROLLING && play.game.shot.skill==1 && !play.game.energy[0]);
    EXPECT(play.hold);
    test_key('B');EXPECT(!play.hold && play.watch_yaw==-PI*.5);
    test_key('B');EXPECT(!play.hold && play.watch_yaw==play.stick.a+play.orbit);
    test_key('B');EXPECT(play.hold && play.overview==1.);
    int n=0;
    while(play.phase==ROLLING && ++n<300)test_draw(.092,NULL);
    EXPECT(n<300 && !play.game.opening);
    log_line("Player break %d ticks, next stage %d",play.game.shot.steps,play.phase);
    test_key(VK_ESCAPE);test_frame();test_button(HOME_SCREEN);
    test_key('3');test_frame();
    EXPECT(play.phase==PLACING && snooker(&play.game) && play.game.count==22);
    Point2 old={play.game.pos.x[0],play.game.pos.z[0]};
    test_drag(ui.w*.5,ui.h*.5,ui.w*.5,ui.h*.5,0);
    EXPECT(play.game.pos.x[0]==old.x && play.game.pos.z[0]==old.z);
    double scale=map_span(),cx=ui.w*.5*(1.-(play.game.t.baulk+.15)/(scale*aspect())),cy=ui.h*.5*(1.+.09/scale);
    test_drag(cx,cy,cx,cy,0);
    EXPECT(fabs(play.game.pos.x[0]-.09)<.005 && fabs(play.game.pos.z[0]-play.game.t.baulk-.15)<.005);
    test_button(CONFIRM);test_frame();
    EXPECT(play.phase==AIMING && !overhead());
    test_key('G');test_frame();
    test_key(VK_ESCAPE);test_frame();test_button(AGAIN);test_frame();
    EXPECT(play.phase==PLACING && !sim.published.n && !play.paths);
    test_key(VK_ESCAPE);test_frame();test_button(HOME_SCREEN);test_frame();
    test_key('1');test_frame();EXPECT(play.phase==AIMING && play.game.mode==CLASSIC);
    test_key('C');for(int i=0;i<14;i++)test_draw(.09,NULL);
    test_draw(.04,L"guide");
    // A deliberate legal but too weak break should hand the table to the bot.
    change_power(.03);test_button(FIRE);
    for(int i=0;i<80 && play.phase!=THINKING;i++)test_draw(.08,NULL);
    EXPECT(play.phase==THINKING && play.game.turn);
    for(int i=0;i<500 && play.phase==THINKING;i++)test_draw(.08,NULL);
    EXPECT(play.phase==STROKING && !play.waiting && play.game.turn);
    for(int i=0;i<5;i++)test_draw(.07,NULL);
    EXPECT(play.phase==ROLLING && play.game.shot.steps>0);
    play.game.win=1;phase(FINISHED);test_draw(.015,L"end");
    test_button(AGAIN);test_frame();EXPECT(play.phase==AIMING && play.game.win<0);
    int w=screen_w,h=screen_h;
    window_proc(window,WM_SIZE,SIZE_RESTORED,MAKELPARAM(1197,723));
    test_frame();test_frame();test_draw(.014,L"small");
    EXPECT(screen_w==1197 && gpu_h==723*(int)samples && !dirty_resize);
    window_proc(window,WM_SIZE,SIZE_RESTORED,MAKELPARAM(w,h));
    test_frame();press_key('P',1);press_key('P',1);test_frame();
    EXPECT(show_fps && gpu_w==w*(int)samples);
    press_key('P',0);test_key('P');test_frame();EXPECT(!show_fps);
    test_key(VK_F3);test_frame();EXPECT(show_fps);
    // Two screen renders, with non-frame fence signals in between.
    FrameMeter meter={.ticket={11,15},.frames=2};
    EXPECT(retire_frames(&meter,10)==0);
    EXPECT(retire_frames(&meter,14)==1);
    EXPECT(retire_frames(&meter,14)==0);
    meter.ticket[0]=19;meter.frames++;
    EXPECT(retire_frames(&meter,20)==2);
    EXPECT(retire_frames(&meter,21)==0);
    input.active=0;
    log_line("Input tests passed: %u checks",checks);
}
#undef EXPECT
#endif
