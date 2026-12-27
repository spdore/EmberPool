#ifndef EMBER_HUD_H
#define EMBER_HUD_H
#include "overlay.h"
#include "setlist.h"

// Coordinates are in logical pixels. Hit testing and rendering use the same rectangles.
enum Action {
    NO_ACTION, BLOCK, START_POOL, START_SKILL, START_SN, OPTIONS, QUIT, RESUME, AGAIN, HOME_SCREEN,
    VIEW_MODE, GUIDE, LOCK_ON, PATHS, SOUND, MUSIC, BACKTRACK, SKIP_TRACK, RANDOMIZE, FULLSCREEN,
    TOP, LOW_CAM, RESET, SPIN, ELEVATION, CHALK_UP, FINE, DIAL, FORCE, FIRE, CONFIRM,
    SKILL_ONE, SKILL_TWO, SKILL_THREE, SKILL_FOUR, FX_LEVEL, MUSIC_LEVEL
};
enum Color { IVORY=0xfff4d7, GOLD=0xf3d590, BRASS=0xd1a15c, LIGHT=0xffefad, SKY=0x94ebdc,
    SHADE=0x091a18, DEEP=0x071211, ACTIVE=0x125544, DIM=0xa6b9ac };
static Box spin_box,angle_box,force_box,volume_box[2];
static int clean_view;
static const wchar_t *mode_titles[]={L"中式八球",L"绝技八球",L"斯诺克"};
static const unsigned accents[]={GOLD,0xffb352,0x9acdfa,0x63e5ca,0xf49090};
static const wchar_t *move_help[]={L"",L"撞散目标球周围的彩球，黑八不受冲击",L"首次合法碰撞后母球立即停住",
    L"首次合法碰撞后，目标球受到袋口牵引",L"首次合法碰撞后母球沿原路回拉"};
static const wchar_t *sn_targets[]={L"彩球",L"红球",L"黄球",L"绿球",L"棕球",L"蓝球",L"粉球",L"黑球"};
static const wchar_t *pool_targets[]={L"开球",L"全色",L"花色",L"黑八"};
static const wchar_t *camera_names[]={L"全景跟随",L"保持视角",L"侧面全景"};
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
static void title_screen(void){
    double c=fmax(308.,ui.w*.286),m=ui.h*.5;
    paint(box(0,0,ui.w,ui.h),0x020605,.14,0,0);
    icon(CREST,box(c-248,m-324,496,265));
    for(int i=0;i<3;i++){
        double y=m+3.+i*82.;
        Box b=box(c-190,y-38,380,76);
        int over=hot(box(c-180,y-34,360,68),START_POOL+i);
        icon(over?CHOICE_ON:CHOICE,b);
        icon(i==2?RED_ICON:EIGHT_ICON,box(c-130,y-22,44,44));
        if(i==1){
            dot_ui(c-92,y-12,9,BRASS,1.);
            centre(c-92,y-12,13,DEEP,L"+");
        }
        centre(c,y,23,over?LIGHT:IVORY,mode_titles[i]);
        centre(c+117,y,15,GOLD,i==0?L"1":i==1?L"2":L"3");
    }
    divider(c-120,m+235,240);
    chip(box(c-137,m+258,130,40),OPTIONS,L"设置与操作",0);
    chip(box(c+7,m+258,130,40),QUIT,L"退出游戏",0);
}
static void scoreboard(void){
    const Match *g=&play.game;
    double c=ui.w*.5,y=45;
    icon(SCORE_PANEL,box(c-248,y-37,496,98.8));
    for(int side=0;side<2;side++){
        int active=side==g->turn;
        int sign=side?1:-1;
        wchar_t n[16];
        swprintf(n,COUNT(n),L"%03d",g->score[side]);
        centre(c+171*sign,y,20,active?LIGHT:DIM,side?L"电脑":L"玩家");
        int dim=1;
        for(int j=0;j<3;j++){
            if(n[j]!=L'0'||j==2)dim=0;
            wchar_t digit[]={n[j],0};
            centre(c+78*sign+31.25*(j-1),y-1,30,dim?0x403d32:IVORY,digit);
        }
        if(active)line_ui(c+152*sign,y+19,c+190*sign,y+19,2,SKY,.96);
    }
    int target=on_ball(g);
    const wchar_t *goal=snooker(g)?sn_targets[target]:target<0&&!g->opening?L"未分":pool_targets[target+1];
    centre(c,y,16,LIGHT,goal);
}
static void skills_bar(double x,double y){
    boundary();
    Match *g=&play.game;
    int hover=0;
    for(int j=0;j<5;j++)
        dot_ui(x-17.,y+4.+8*j,3.,j<g->energy[0]?GOLD:0x406256,1.);
    for(int i=1;i<=4;i++){
        int armed=play.stick.skill==i,rest=g->cool[0][i];
        Box b=box(x+(i-1)*96.,y,90.,41.);
        int over=hot(b,SKILL_ONE+i-1);
        if(over)hover=i;
        border(b,armed,over);
        unsigned ink=available(g,i)?accents[i]:DIM;
        wchar_t key[8];
        swprintf(key,COUNT(key),L"%d",i);
        centre(b.x+14,y+19,14,ink,key);
        centre(b.x+43,y+19,16,ink,moves[i]);
        if(rest){
            swprintf(key,COUNT(key),L"%d",rest);
            centre(b.x+75,y+19,14,GOLD,key);
        }else for(int j=0;j<price[i];j++)dot_ui(b.x+74,y+19.+(j-(price[i]-1)*.5)*8.,2.45,ink,.95);
    }
    if(hover){
        wchar_t info[112];
        int rest=g->cool[0][hover];
        if(rest)swprintf(info,COUNT(info),L"%ls  ·  再击 %d 杆后可用",moves[hover],rest);
        else swprintf(info,COUNT(info),L"%ls  ·  消耗 %d 点能量",move_help[hover],price[hover]);
        double width=text_width(info,15.)+32.;
        paint(box(x+189.-width*.5,y-45,width,35.),DEEP,.94,8.,0.);
        centre(x+189.,y-28.,15.,IVORY,info);
    }
}
static void notice_bar(const wchar_t *s,double y);
static void stroke_controls(void){
    const Stroke *s=&play.stick;
    double w=ui.w,h=ui.h,c=w*.5;
    wchar_t caption[40];
    spin_box=box(22,h-(overhead()?134:153),127,127);
    int hover=hot(spin_box,SPIN);
    icon(SPIN_RIM,spin_box);
    double x=85.5+s->side*44.5,y=spin_box.y+63.5-s->high*44.5;
    dot_ui(x,y,7.,DEEP,.66);dot_ui(x,y,5.9,0xff5645,1.);dot_ui(x-1.6,y-1.9,1.8,IVORY,.85);
    if(hover)notice_bar(L"WASD  调整击球点",115.);
    boundary();
    angle_box=box(151,h-130,169,98);
    int angle_hot=hot(angle_box,ELEVATION);
    icon(ANGLE_FACE,angle_box);
    double ox=angle_box.x+.216*angle_box.w,oy=angle_box.y+.91*angle_box.h;
    double ax=ox+95*cos(s->elev),ay=oy-95*sin(s->elev);
    line_ui(ox,oy,ax,ay,5,0x543a1f,1.);
    line_ui(ox,oy,ax,ay,2.4,LIGHT,1.);
    dot_ui(ox,oy,5.,GOLD,1.);
    swprintf(caption,COUNT(caption),L"%d°",(int)round(s->elev*180./PI));
    centre(236,h-19,15,IVORY,angle_hot?L"Q / E  杆角":caption);
    swprintf(caption,COUNT(caption),L"C  巧粉 %d%%  ×%d",(int)round(play.game.chalk*100),play.game.uses[0]);
    if(chip(box(142,28,151,39),CHALK_UP,caption,0))
        notice_bar(L"擦巧粉延长辅助线",115.);
    boundary();
    Box ruler=box(c-188,h-75.,376,49.);
    border(ruler,0,hot(ruler,DIAL));
    double step=8.,shift=remainder(s->a*180./PI*4.,10.);
    int n=(int)round(s->a*180./PI*4.-shift);
    for(int j=-27;j<=27;j++){
        double dx=(j-shift)*step;
        if(fabs(dx)>175.)continue;
        double length=(j+n)%10==0?21.:(j+n)%5==0?15.:9.;
        line_ui(c+dx,h-43.-length,c+dx,h-43.,1.25,GOLD,.96-.44*square(dx/176.));
    }
    line_ui(c,h-71,c,h-33,2.4,SKY,1);
    chip(box(c-279,h-70.,81,39),FINE,L"F 微调",play.fine);
    chip(box(c+198,h-70.,81,39),PATHS,L"G 预测",play.paths);
    if(arcade(&play.game))skills_bar(c-189.,h-130.);
    boundary();
    Box gauge=box(w-380.,h-89.,252,41.);
    icon(GAUGE,gauge);
    force_box=box(gauge.x+gauge.w*.205,gauge.y,gauge.w*.683,gauge.h);
    hot(gauge,FORCE);
    paint(box(force_box.x,force_box.y+15,force_box.w*s->p,11),s->p>.8?0xf8ae5e:SKY,.96,4,0);
    swprintf(caption,COUNT(caption),L"力度  %d%%",(int)round(s->p*100));
    centre(w-246,h-108,16,IVORY,caption);
    Box fire=box(w-128.,h-130.,108,108);
    if(hot(fire,FIRE)||play.charge)dot_ui(w-74.,h-76.,54.,GOLD,.35);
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
    chip(box(23,28,110,39),OPTIONS,L"Esc  设置",0);
    if(play.phase==AIMING){
        chip(box(ui.w-410,28,93,39),LOCK_ON,L"L  锁定",play.anchor);
        chip(box(ui.w-311,28,93,39),LOW_CAM,L"H  低机位",play.low&&!play.top);
    }
    if(play.phase!=PLACING){
        chip(box(ui.w-212,28,93,39),TOP,L"V  俯视",overhead());
        chip(box(ui.w-113,28,90,39),RESET,L"R  回正",0);
    }
    if(play.phase==PLACING){
        const wchar_t *s=play.game.hand==IN_D?L"点击 D 区放置母球":play.game.hand==KITCHEN?L"点击开球线后方放置母球":L"点击台面空位放置母球";
        notice_bar(s,ui.h-100);
        chip(box(ui.w*.5-90,ui.h-68,180,42),CONFIRM,L"确认位置  Enter",1);
    }else if(play.phase==AIMING)stroke_controls();
    else if(play.phase==THINKING)notice_bar(L"电脑正在瞄准",ui.h-50.);
    else if(play.phase==ROLLING&&play.stick.skill)notice_bar(moves[play.stick.skill],ui.h-50.);
    if(play.banner && play.time<play.fade_at)notice_bar(play.banner,117.);
}
static void modal(double width,double height,const wchar_t *title){
    ui.buttons=0;
    hot(box(0,0,ui.w,ui.h),BLOCK);
    paint(box(0,0,ui.w,ui.h),0x020805,.59,0.,0.);
    double x=(ui.w-width)*.5,y=(ui.h-height)*.5;
    Box b=box(x,y,width,height);
    paint(b,0x0b221f,.99,19,0);
    paint(b,GOLD,.88,19,1.3);
    paint(box(x+6,y+6,width-12,height-12),BRASS,.4,14,1.);
    centre(ui.w*.5,y+42,24,LIGHT,title);
    divider(x+40,y+76,width-80);
}
static void mixer_row(double x,double y,int row,int percent,const wchar_t *name){
    Box b=volume_box[row]=box(x+60,y,150.,37);
    hot(b,row?MUSIC_LEVEL:FX_LEVEL);
    label(x,y+18,15.,IVORY,LEFT_TEXT,name);
    paint(box(b.x,y+15,b.w,6),DEEP,1,3,0);
    paint(box(b.x,y+15,b.w*percent*.01,6),GOLD,.95,3,0);
    dot_ui(b.x+b.w*percent*.01,y+18,6.,IVORY,1.);
    wchar_t v[10];
    swprintf(v,COUNT(v),L"%d%%",percent);
    label(x+265,y+18,14.,GOLD,RIGHT_TEXT,v);
}
static void settings_screen(void){
    double c=ui.w*.5,t=(ui.h-634.)*.5;
    modal(686.,634.,play.phase==MENU?L"游戏设置":L"已暂停");
    double x=c-301.;
    chip(box(x,t+97,142,40),GUIDE,L"辅助线",settings.guide);
    chip(box(x+153,t+97,142,40),LOCK_ON,L"锁定瞄准视角",settings.stable);
    chip(box(x+307,t+97,142,40),VIEW_MODE,camera_names[settings.view],0);
    chip(box(x+460,t+97,142,40),FULLSCREEN,settings.fullscreen?L"切换窗口":L"切换全屏",0);
    mixer_row(x+10,t+156,0,settings.sfx,L"音效");
    mixer_row(x+319,t+156,1,settings.music,L"音乐");
    chip(box(x,t+210,82,39),SOUND,settings.muted?L"取消静音":L"静音",settings.muted);
    chip(box(x+93,t+210,76,39),BACKTRACK,L"上一首",0);
    centre(c,t+230,16,IVORY,song_title(settings.track));
    chip(box(x+433,t+210,76,39),SKIP_TRACK,L"下一首",0);
    chip(box(x+520,t+210,82,39),RANDOMIZE,L"随机播放",settings.shuffle);
    divider(x,t+274.,602.);
    static const wchar_t *help[][2]={
        {L"左键点选或拖动",L"瞄准目标球或调整方向"},
        {L"右键拖动  /  滚轮",L"环绕、俯仰和缩放镜头"},
        {L"方向键  /  Shift",L"调整方向与力度，按住 Shift 微调"},
        {L"WASD  /  Q E  /  X",L"调整击球点、杆角或重置杆法"},
        {L"空格  /  Enter",L"按住蓄力并松开击球，或直接击球"},
        {L"1  2  3  4",L"选择绝技，再按一次取消"},
        {L"Tab  /  P 或 F3  /  F11  /  Esc",L"隐藏界面、显示帧率、切换全屏或暂停"}
    };
    for(unsigned i=0;i<COUNT(help);i++){
        label(x+21,t+304.+i*32.,15.,GOLD,LEFT_TEXT,help[i][0]);
        label(x+261,t+304.+i*32.,15.,IVORY,LEFT_TEXT,help[i][1]);
    }
    divider(x,t+526,602.);
    if(play.phase==MENU){
        chip(box(c-173,t+551,166,48),RESUME,L"返回",1);
        chip(box(c+7,t+551,166,48),QUIT,L"退出游戏",0);
    }else{
        chip(box(x,t+551,142,48),RESUME,L"继续游戏",1);
        chip(box(x+153,t+551,142,48),AGAIN,L"重新开局",0);
        chip(box(x+307,t+551,142,48),HOME_SCREEN,L"主菜单",0);
        chip(box(x+460,t+551,142,48),QUIT,L"退出游戏",0);
    }
}
static void end_screen(void){
    double c=ui.w*.5,y=.5*ui.h;
    modal(500,246,play.game.win?L"电脑获胜":L"你赢了");
    wchar_t score[40];
    swprintf(score,COUNT(score),L"%ls    %d   -   %d",mode_titles[play.game.mode],play.game.score[0],play.game.score[1]);
    centre(c,y-6,22,IVORY,score);
    chip(box(c-187,y+39,180,46),AGAIN,L"再来一局",1);
    chip(box(c+7,y+39,180,46),HOME_SCREEN,L"主菜单",0);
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
        swprintf(msg,COUNT(msg),L"%.0f FPS    %d × %d",fps,screen_w,screen_h);
        Box b=box(22.,78.,text_width(msg,15)+22,31.);
        paint(b,DEEP,.9,6,0);centre(b.x+b.w*.5,93.5,15,SKY,msg);
    }
    boundary();
}
#endif
