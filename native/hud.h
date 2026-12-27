#ifndef EMBER_HUD_H
#define EMBER_HUD_H
#include "overlay.h"
#include "setlist.h"

// Coordinates are in logical pixels. Hit testing and rendering use the same rectangles.
enum Action {
    NO_ACTION, BLOCK, START_POOL, START_SKILL, START_SN, OPTIONS, QUIT, RESUME, AGAIN, HOME_SCREEN,
    VIEW_MODE, GUIDE, LOCK_ON, PATHS, SOUND, MUSIC, BACKTRACK, SKIP_TRACK, RANDOMIZE, FULLSCREEN,
    TOP, LOW_CAM, RESET, SPIN, ELEVATION, CHALK_UP, FINE, DIAL, FORCE, FIRE, CONFIRM,
    SKILL_ONE, SKILL_TWO, SKILL_THREE, SKILL_FOUR, FX_LEVEL, MUSIC_LEVEL, FINE_ON, FINE_OFF, HELP
};
enum Color { IVORY=0xfff4d7, GOLD=0xf3d590, BRASS=0xd1a15c, LIGHT=0xffefad, SKY=0x94ebdc,
    SHADE=0x091a18, DEEP=0x071211, ACTIVE=0x125544, DIM=0xa6b9ac };
static Box spin_box,angle_box,force_box,volume_box[2];
static int clean_view;
static const wchar_t *mode_titles[]={L"中式八球",L"绝技八球",L"斯诺克"};
static const unsigned accents[]={GOLD,0xffb352,0x9acdfa,0x63e5ca,0xf49090};
static const wchar_t *move_help[]={L"",L"撞散目标球周围的彩球，黑八不受冲击",L"首次合法碰撞后母球立即停住",
    L"首次合法碰撞后，目标球受到袋口牵引",L"首次合法碰撞后母球沿原路回拉"};
static const wchar_t *camera_names[]={L"顺杆拉远",L"保持机位",L"侧面全景"};
static const wchar_t *song_title(int track){return setlist[track];}
static void border(Box b,int active,int over){
    paint(b,active?ACTIVE:over?0x214438:SHADE,.94,8,0);
    paint(b,active||over?LIGHT:BRASS,active||over?.98:.62,8,active?1.6:1.);
}
static int chip(Box b,int id,const wchar_t *s,int active){
    boundary();
    int over=hot(b,id);
    border(b,active,over);
    centre(b.x+b.w*.5,b.y+b.h*.5,15.,active||over?LIGHT:IVORY,s);
    boundary();
    return over;
}
static void divider(double x,double y,double w){
    line_ui(x,y,x+w,y,1.,BRASS,.47);
    dot_ui(x,y,2,BRASS,.92);dot_ui(x+w,y,2,BRASS,.92);
}
// The same logical rectangles as app/style.css are used for input and draw.
static void detail(int x,int y,int w,int h,Box b) {
    Sprite s=images[CONTROLS];
    sprite((Sprite){s.x+x,s.y+y,w,h},b,0xffffffu,1.);
}
static Box expand_icon(Box b,double factor){
    double dx=b.w*(factor-1.)*.5,dy=b.h*(factor-1.)*.5;
    return box(b.x-dx,b.y-dy,b.w+2.*dx,b.h+2.*dy);
}
static void round_button(double x,double y,double w,int slot,int action,double size,int active) {
    boundary();
    Box b=box(x,y,w,w);
    if(hot(b,action))b=expand_icon(b,1.055);
    icon(BUTTON,b);
    if(active)detail(554,556,92,92,expand_icon(b,.72));
    detail(4+128*slot,4,120,120,expand_icon(b,size/w));
    boundary();
}
static void menu_corners(void){
    double edge=18./ui.scale;
    paint(box(edge,edge,ui.w-2*edge,ui.h-2*edge),0xddb36b,.26,0,1./ui.scale);
    for(int i=0;i<4;i++){
        int sx=(i&1)?-1:1,sy=(i&2)?-1:1;
        double x=sx>0?edge:ui.w-edge,y=sy>0?edge:ui.h-edge;
        for(int j=0;j<2;j++){
            double d=6.*j/ui.scale,n=(j?51.:84.)/ui.scale;
            double u=x+sx*d,v=y+sy*d;
            line_ui(u,v,u+sx*n,v,1./ui.scale,GOLD,.9);
            line_ui(u,v,u,v+sy*n,1./ui.scale,GOLD,.9);
        }
        centre(x+15*sx/ui.scale,y+15*sy/ui.scale,16/ui.scale,GOLD,L"◇");
    }
}
static void title_screen(void){
    double c=ui.w*.244;
    double w=limit(fmin(screen_w*.36,screen_h*.62),fmin(332.,screen_w*.46),790.)/ui.scale;
    double h=w*286./536.,bw=.72*w,bh=.2*bw;
    double gap=limit(screen_h*.014,10.,25.)/ui.scale;
    double t=ui.h*.5-.49*(h+w*.05+3*bh+2*gap);
    detail(4,136,640,360,box(0,0,ui.w,ui.h));
    menu_corners();
    icon(CREST,box(c-w*.5,t,w,h));
    int focus=0;
    for(int j=0;j<3;j++){
        Box b=box(c-.5*bw,t+h+w*.05+j*(bh+gap),bw,bh);
        if(inside(b,ui.mx,ui.my))focus=j;
    }
    for(int i=0;i<3;i++){
        Box b=box(c-bw*.5,t+h+w*.05+i*(bh+gap),bw,bh);
        if(hot(b,START_POOL+i))b=expand_icon(b,1.04);
        icon(i==focus?CHOICE_ON:CHOICE,b);
        Box badge=box(b.x+b.w*.16,b.y+b.h*.15,b.h*.7,b.h*.7);
        if(i==1)detail(516,4,120,120,badge);
        else icon(i==2?RED_ICON:EIGHT_ICON,badge);
        double font=limit(fmin(.0185*screen_w,.0315*screen_h),19.,42.)/ui.scale;
        int count=(int)wcslen(mode_titles[i]);
        for(int j=0;j<count;j++){
            wchar_t ch[]={mode_titles[i][j],0};
            centre(c+font*(.64+1.16*(j-(count-1)*.5)),b.y+b.h*.5,font,i==focus?0x2d1807:0xffe4ac,ch);
        }
    }
    round_button(44,44,58,0,OPTIONS,25,0);
}
static void scoreboard(void){
    const Match *g=&play.game;
    double c=ui.w*.5,y=48;
    icon(SCORE_PANEL,box(c-246,12,492,98));
    for(int side=0;side<2;side++){
        int active=side==g->turn,sign=side?1:-1;
        double mid=c+168*sign;
        wchar_t n[16];
        swprintf(n,COUNT(n),L"%03d",g->score[side]);
        if(snooker(g)||g->group[side]<0)
            centre(mid,y-1,22,active?0xffdc8e:0xb5aa91,side?L"电脑":L"玩家");
        else {
            dot_ui(mid,y,17,0xf9edcc,1.);
            if(g->group[side])paint(box(mid-16,y-7,32,14),0xba4d22,1,5,0);
            else dot_ui(mid,y,16,0xa53320,1.);
            dot_ui(mid-6,y-6,3,IVORY,.7);
        }
        int dim=1;
        for(int j=0;j<3;j++){
            if(n[j]!=L'0'||j==2)dim=0;
            wchar_t digit[]={n[j],0};
            double x=c+77*sign+31.*(j-1);
            centre(x,y,32,dim?0x403d38:0xffedbf,digit);
            line_ui(x-14,y,x+14,y,1.,0x080400,.42);
        }
        if(active){
            line_ui(mid-32,78,mid+32,78,3,GOLD,.85);
            line_ui(mid-15,78,mid+15,78,2,IVORY,.94);
        }
    }
    int target=on_ball(g);
    if(!snooker(g))icon(EIGHT_ICON,box(c-24,y-21,48,48));
    else {
        static const unsigned colors[]={0xa8487a,0xdb171a,0xfcd023,0x139457,0x95522d,0x2479ce,0xed869d,0x08090a};
        dot_ui(c,y+3,22,colors[(unsigned)target<COUNT(colors)?target:0],1.);
        dot_ui(c-8,y-5,4,IVORY,.64);
        if(!target)centre(c,y+3,12,IVORY,L"彩球");
    }
    boundary();
}
static void skills_bar(void){
    Match *g=&play.game;
    int chosen=play.stick.skill;
    double x=25,y=102;
    paint(box(x,y,130,30),SHADE,.84,0,0);
    line_ui(x,y,x+130,y,1,BRASS,.92);line_ui(x,y+30,x+130,y+30,1,BRASS,.92);
    centre(x+38,y+15,14,GOLD,L"你");
    for(int j=0;j<5;j++)centre(x+55+j*12,y+15,12,GOLD,j<g->energy[0]?L"◆":L"◇");
    for(int i=1;i<=4;i++){
        Box b=box(x,y+38+(i-1)*46,130,40);
        int armed=play.stick.skill==i,rest=g->cool[0][i],enabled=available(g,i);
        int over=play.phase==AIMING&&hot(b,SKILL_ONE+i-1);
        if(over)chosen=i;
        unsigned ink=enabled?accents[i]:DIM;
        paint(b,armed||over?0x3f321d:0x071e19,enabled?.93:.64,3.,0.);
        paint(b,armed||over?ink:0xac884e,1.,3.,armed||over?2:1);
        paint(box(x+1,b.y+1,3,38),ink,.93,1,0);
        wchar_t key[16];
        swprintf(key,COUNT(key),L"%d",i);
        centre(x+18,b.y+20,17,ink,key);
        centre(x+54,b.y+20,20,enabled?0xffeecd:DIM,moves[i]);
        swprintf(key,COUNT(key),rest?L"冷却 %d":L"◆%d",rest?rest:price[i]);
        label(x+121,b.y+20,12,ink,RIGHT_TEXT,key);
    }
    const wchar_t *help=chosen?move_help[chosen]:play.phase==AIMING?L"按 1–4 选绝技，再按取消 · 合法击球恢复一格":L"";
    double left=x+4,top=y+236;
    for(const wchar_t *p=help;*p;p++){
        wchar_t ch[]={*p,0};
        double size=text_width(ch,13);
        if(left+size>x+149){left=x+4;top+=21;}
        label(left,top,13,IVORY,LEFT_TEXT,ch);
        left+=size;
    }
    boundary();
}
static void notice_bar(const wchar_t *s,double y);
static int precise_aim(void);
static void stroke_controls(void){
    const Stroke *s=&play.stick;
    double w=ui.w,h=ui.h,c=w*.5;
    wchar_t caption[40];
    spin_box=box(35,h-159,128,128);
    hot(spin_box,SPIN);
    icon(SPIN_RIM,spin_box);
    double x=99+s->side*44.8,y=h-95-s->high*44.8;
    line_ui(67,h-95,131,h-95,1,0x452912,.55);
    line_ui(99,h-127,99,h-63,1,0x452912,.55);
    dot_ui(x,y,7.,DEEP,.66);dot_ui(x,y,6.,0xb63318,1.);dot_ui(x-1.6,y-1.9,1.8,IVORY,.85);
    boundary();
    angle_box=box(178,h-140,156,90);
    hot(angle_box,ELEVATION);
    icon(ANGLE_FACE,angle_box);
    double ox=angle_box.x+119,oy=angle_box.y+81;
    double ax=ox-95*cos(s->elev),ay=oy-95*sin(s->elev);
    line_ui(ax,ay,ox,oy,5,0x543a1f,1.);
    line_ui(ax+12*cos(s->elev),ay+12*sin(s->elev),ox,oy,3.2,LIGHT,1.);
    swprintf(caption,COUNT(caption),L"%d°",(int)round(s->elev*180./PI));
    label(347,h-104,21,IVORY,RIGHT_TEXT,caption);
    boundary();
    round_button(164,h-187,62,3,CHALK_UP,35,0);
    double coating=play.game.chalk;
    for(int i=0;i<32;i++){
        double a=i*(TAU/32.),b=(i+1)*(TAU/32.);
        line_ui(195+23.5*sin(a),h-156-23.5*cos(a),195+23.5*sin(b),h-156-23.5*cos(b),
                2.4,i<coating*32?0x76d8ff:0x69432a,1.);
    }
    Box left=box(204,h-147,34,23);
    paint(left,DEEP,1,11,0);paint(left,GOLD,1,11,1.);
    swprintf(caption,COUNT(caption),L"×%d",play.game.uses[0]);
    centre(221,h-135.5,15,IVORY,caption);
    boundary();
    int fine=precise_aim();
    Box ruler=box(c-66,h-81,132,38);
    detail(4,544,488,104,box(c-122,h-88,244,52));
    hot(ruler,DIAL);
    double step=fine?6.:12.,phase=remainder(s->a*180./PI*(fine?500.:8.33333333333),step*4.);
    for(int j=-14;j<=14;j++){
        double dx=step*j-phase;
        if(fabs(dx)>63.)continue;
        double len=j%4?6.:12.;
        line_ui(c+dx,h-62-len,c+dx,h-62+len,j%4?1.:2.,GOLD,1.-.72*square(square(dx/64.)));
    }
    detail(504,544,26,76,box(c-6.5,h-81,13,38));
    for(int i=0;i<2;i++){
        double mid=c+(i?96.:-96.);
        Box b=box(mid-26,h-88,52,52);
        hot(b,i?FINE_ON:FINE_OFF);
        icon(BUTTON,b);
        if(fine==i)detail(554,556,92,92,expand_icon(b,.72));
        centre(mid,h-62,21,fine==i?0x33210e:0xc8b58c,i?L"细":L"粗");
    }
    boundary();
    double gx=w-498,gy=h-95;
    icon(GAUGE,box(gx,gy-32,396,64));
    force_box=box(gx+81,gy-30,270,60);
    hot(force_box,FORCE);
    double charge=limit((s->p-.03)/.97,0,1);
    int span=(int)round(540*charge);
    if(span)detail(4,504,span,26,box(gx+81,gy-6,span*.5,13));
    double pos=gx+81+270*charge;
    paint(box(pos-2,gy-16,4,32),LIGHT,1.,.6,0);
    paint(box(pos-4,gy-16,8,4),GOLD,1.,.6,0);
    paint(box(pos-4,gy+12,8,4),GOLD,1.,.6,0);
    swprintf(caption,COUNT(caption),L"%d%%",(int)round(s->p*100));
    centre(gx+42,gy,21,IVORY,caption);
    Box fire=box(w-142,h-147,104,104);
    if(hot(fire,FIRE)||play.charge)fire=expand_icon(fire,1.055);
    icon(STRIKE_ICON,fire);
}
static void notice_bar(const wchar_t *s,double y){
    boundary();
    double width=text_width(s,16.)+45.;
    paint(box((ui.w-width)*.5,y-19.,width,38.),DEEP,.9,12,0);
    centre(ui.w*.5,y,16.,IVORY,s);
    boundary();
}
static void play_screen(void){
    scoreboard();
    round_button(30,25,58,0,OPTIONS,25,0);
    if(play.phase!=PLACING){
        round_button(ui.w-88,25,58,1,TOP,25,overhead());
        round_button(ui.w-81,94,44,2,RESET,21,0);
    }
    if(arcade(&play.game))skills_bar();
    if(play.phase==PLACING){
        const wchar_t *s=play.game.hand==IN_D?L"点击 D 区放置母球":play.game.hand==KITCHEN?L"点击开球线后方放置母球":L"点击台面空位放置母球";
        notice_bar(s,ui.h-100);
        chip(box(ui.w*.5-90,ui.h-68,180,42),CONFIRM,L"确认位置  Enter",1);
    }else if(play.phase==AIMING)stroke_controls();
    else if(play.phase==THINKING)notice_bar(L"电脑正在瞄准",ui.h-50.);
    else if(play.phase==ROLLING&&play.stick.skill)notice_bar(moves[play.stick.skill],ui.h-50.);
    if(play.banner && play.time<play.fade_at)notice_bar(play.banner,117.);
}
static int shortcuts;
static void backdrop(void){
    ui.buttons=0;
    hot(box(0,0,ui.w,ui.h),BLOCK);
    paint(box(0,0,ui.w,ui.h),0x04100e,.82,0,0);
    detail(4,136,640,360,box(0,0,ui.w,ui.h));
}
static int setting_row(double x,double y,const wchar_t *text,int action) {
    Box r=box(x,y,394,54);
    int over=action>0 && hot(r,action);
    if(over)paint(r,0x77582a,.28,0.,0.);
    label(x+14,y+27,23,over?LIGHT:IVORY,LEFT_TEXT,text);
    line_ui(x,y+54,x+394,y+54,1.,BRASS,.3);
    return over;
}
static void mixer_row(double x,double y,int row,int percent,const wchar_t *name){
    setting_row(x,y,name,0);
    Box b=volume_box[row]=box(x+215,y+4,155,46);
    hot(b,row?MUSIC_LEVEL:FX_LEVEL);
    double end=b.x+b.w*percent*.01;
    paint(box(b.x,y+25,b.w,4),IVORY,.23,0,0);
    paint(box(b.x,y+25,end-b.x,4),GOLD,1.,0,0);
    centre(end,y+26,19,IVORY,L"◆");
}
static void toggle_row(double x,double y,int action,const wchar_t *name,int on){
    setting_row(x,y,name,action);
    paint(box(x+324,y+15,48,24),on?0x305443:0x161d19,1.,2.,0.);
    paint(box(x+324,y+15,48,24),on?GOLD:BRASS,.8,2.,1.);
    paint(box(x+(on?351:327),y+18,18,18),on?LIGHT:0x897d67,1.,1.,0.);
}
static void settings_screen(void){
    backdrop();
    double x=.1*ui.w,t=.5*ui.h-353;
    centre(x+197,t+34,64,0xf5d18c,L"球房设置");
    divider(x,t+88,394);
    Box resume=box(x+30,t+108,334,66);
    icon(hot(resume,RESUME)?CHOICE_ON:CHOICE,resume);
    centre(x+197,t+141,26,inside(resume,ui.mx,ui.my)?0x33210e:IVORY,L"继续游戏");
    mixer_row(x,t+190,0,settings.sfx,L"音效");
    mixer_row(x,t+244,1,settings.music,L"音乐");
    chip(box(x,t+305,58,36),SOUND,settings.muted?L"开启":L"静音",0);
    chip(box(x+64,t+305,42,36),BACKTRACK,L"‹",0);
    chip(box(x+111,t+305,206,36),RANDOMIZE,song_title(settings.track),settings.shuffle);
    chip(box(x+322,t+305,72,36),SKIP_TRACK,L"下一首",0);
    toggle_row(x,t+350,GUIDE,L"巧粉引导线",settings.guide);
    setting_row(x,t+404,L"出杆镜头",VIEW_MODE);
    label(x+373,t+431,19,LIGHT,RIGHT_TEXT,camera_names[settings.view]);
    toggle_row(x,t+458,FULLSCREEN,L"全屏",settings.fullscreen);
    setting_row(x,t+512,L"操作快捷键",HELP);
    label(x+373,t+539,18,GOLD,RIGHT_TEXT,shortcuts?L"−":L"+");
    if(play.phase!=MENU){
        setting_row(x,t+566,L"返回球房",HOME_SCREEN);
        Box again=box(x+232,t+567,158,52);
        int over=hot(again,AGAIN);
        centre(x+307,t+593,19,over?LIGHT:GOLD,L"重新开局");
    }
    setting_row(x,t+620,L"退出游戏",QUIT);
    if(!shortcuts)return;
    static const wchar_t *help[][2]={
        {L"左键拖动 / ← →",L"瞄准 / 逐格调整"},
        {L"F / 按住 Shift",L"切换粗细 / 临时细调"},
        {L"C / 蓝色巧粉",L"擦杆头"},
        {L"右键拖动 / 滚轮",L"环视或平移 / 缩放"},
        {L"V / R / H / L",L"俯视 / 回正 / 贴台 / 锁定"},
        {L"单击球 / 台面",L"瞄球心 / 指方向"},
        {L"B / G",L"切换出杆镜头 / 人机预演"},
        {L"↑ ↓ / 回车",L"力度 / 击球"},
        {L"按住空格",L"蓄力，松开击球"},
        {L"W A S D / X",L"击球点 / 居中"},
        {L"Q E",L"抬杆角度"},
        {L"1  2  3  4",L"选择绝技，再按一次取消"},
        {L"P / F3 / Tab",L"实时帧率 / 隐藏界面"},
        {L"Esc / F11",L"设置 / 全屏"}
    };
    double a=ui.w*.453;
    for(unsigned i=0;i<COUNT(help);i++){
        label(a,t+32.+i*49.,18,GOLD,LEFT_TEXT,help[i][0]);
        label(a+243,t+32.+i*49.,18,IVORY,LEFT_TEXT,help[i][1]);
        line_ui(a,t+55+i*49.,a+510,t+55+i*49.,1,BRASS,.33);
    }
}
static void end_screen(void){
    backdrop();
    double c=ui.w*.5,y=.5*ui.h;
    centre(c,y-139,60,GOLD,play.game.win?L"电脑获胜":L"你赢了");
    divider(c-194,y-79,388);
    wchar_t score[40];
    swprintf(score,COUNT(score),L"%ls    %d   -   %d",mode_titles[play.game.mode],play.game.score[0],play.game.score[1]);
    centre(c,y-27,24,IVORY,score);
    for(int i=0;i<2;i++){
        Box b=box(c-161.,y+24+i*80,322,64);
        int over=hot(b,i?HOME_SCREEN:AGAIN);
        icon(over?CHOICE_ON:CHOICE,b);
        centre(c,b.y+32,24,over?0x33210e:IVORY,i?L"返回球房":L"再来一局");
    }
}
static void compose_interface(void){
    ui.count=ui.buttons=0;
    layers_used=layer_start=0;
    layout();
    if(play.phase==MENU)title_screen();
    else if(play.phase==FINISHED)end_screen();
    else if(!panel && !clean_view)play_screen();
    if(panel)settings_screen();
    if(show_fps){
        boundary();
        wchar_t msg[56];
        swprintf(msg,COUNT(msg),L"%.0f FPS",fps);
        double x=play.phase==MENU?113.:99.,y=play.phase==MENU?73.:54.;
        label(x+1,y+1,18,DEEP,LEFT_TEXT,msg);
        label(x,y,18,IVORY,LEFT_TEXT,msg);
    }
    boundary();
}
#endif
