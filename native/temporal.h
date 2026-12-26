#ifndef EMBER_TEMPORAL_H
#define EMBER_TEMPORAL_H
// Static views still use the independent 2x2 subpixel render and cached
// D32 depth. During motion, reproject a 16-position jitter sequence.
// A view change always renders all the visible geometry, at full output.
static struct {
    Image color,depth,history[2];
    Lens prev;
    float pose[24];
    int active,index,age,valid;
    unsigned sequence,draws;
} history;
static void resize_history(void){
    if(!temporal)return;
    RELEASE(history.color.r);RELEASE(history.depth.r);
    for(int i=0;i<2;i++)RELEASE(history.history[i].r);
    history.valid=history.age=0;
    history.color=canvas_image(screen_w,screen_h,HDR,1,1);
    history.depth=depth_image(screen_w,screen_h,1);
    write_view(5,history.color,0,0);
    for(int i=0;i<2;i++){
        history.history[i]=image_alloc(screen_w,screen_h,HDR,1,1,D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET,SAMPLING);
        write_view(6+i,history.history[i],0,0);
        read_view(17+3*i,history.color);
        read_view(18+3*i,history.depth);
        read_view(19+3*i,history.history[i]);
    }
}
static void frame_projection(void){
    if(!temporal)return;
    static const int pattern[16][2]={
        {-1,-5},{1,5},{-5,1},{5,-1},{-3,3},{3,-3},{7,7},{-7,-7},
        {1,-7},{-1,7},{7,1},{-7,-1},{3,3},{-3,-3},{-5,5},{5,-5}};
    int same=!memcmp(history.pose,gpu_data,sizeof history.pose);
    if(!same)memcpy(history.pose,gpu_data,sizeof history.pose);
    history.active=(!same||!cache.ready);
    if(!history.active){
        if(history.valid)cache.age=0;
        history.valid=0;
        color_target=4;depth_target=0;
        gpu_w=screen_w*samples;gpu_h=screen_h*samples;
        return;
    }
    history.draws++;
    color_target=5;depth_target=1;
    gpu_w=screen_w;gpu_h=screen_h;
    if(history.valid){
        Lens *a=&history.prev;
        V3 delta=sub3(a->eye,lens.eye);
        if(a->ortho!=lens.ortho||dot3(lens.forward,a->forward)<.97||
           dot3(delta,delta)>.08||fabs(a->sy-lens.sy)>.18*lens.sy)history.valid=0;
    }
    if(!history.valid){
        history.age=0;history.prev=lens;history.sequence=0;
    }
    if(history.age<16)history.age++;
    const int *sample=pattern[(history.sequence++)&15u];
    gpu_data[7]=sample[0]/(8.f*screen_w);
    gpu_data[11]+=sample[1]/(8.f*screen_h);
}
static void row_at(float *m,int row,V3 v,double w){
    m[row]=v.x;m[4+row]=v.y;m[8+row]=v.z;m[12+row]=w;
}
static void history_output(void){
    unsigned a=history.index,b=a^1;
    Image source=history.history[b];
    change(source.r,SAMPLING,COLOR_WRITES);
    change(history.color.r,COLOR_WRITES,SAMPLING);
    change(history.depth.r,DEPTH_WRITES,SAMPLING);
    CPU dests[]={descriptor(&rtvs,back_id),descriptor(&rtvs,6+b)};
    CMD(OMSetRenderTargets,2,dests,FALSE,NULL);
    CMD(SetGraphicsRootDescriptorTable,3,sampled(17+3*a));
    Lens *prev=&history.prev;
    V3 w=prev->ortho?v3(0,0,0):prev->forward;
    V3 x=mul3(add3(mul3(prev->right,prev->sx),w),.5);
    V3 y=mul3(sub3(mul3(w,1.-prev->shift),mul3(prev->up,prev->sy)),.5);
    float m[16];
    row_at(m,0,x,prev->ortho*.5-dot3(x,prev->eye));
    row_at(m,1,y,prev->ortho*.5*(1.-prev->shift)-dot3(y,prev->eye));
    row_at(m,2,prev->forward,-dot3(prev->forward,prev->eye));
    row_at(m,3,w,prev->ortho-dot3(w,prev->eye));
    float weight=history.valid?fmin(.895,1.-1./history.age):0.;
    float param[4]={lens.shift,weight,play.phase==ROLLING||play.phase==STROKING,0};
    constants(m,0,16);
    constants(param,20,4);
    fullscreen(TEMPORAL);
    change(history.depth.r,SAMPLING,DEPTH_WRITES);
    change(history.color.r,SAMPLING,COLOR_WRITES);
    change(source.r,COLOR_WRITES,SAMPLING);
    history.index=b;history.valid=1;history.prev=lens;
}
#endif
