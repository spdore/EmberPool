#ifndef EMBER_LENS_H
#define EMBER_LENS_H
typedef struct { double x,y,z; } V3;
static inline V3 v3(double x,double y,double z){return (V3){x,y,z};}
static inline V3 add3(V3 a,V3 b){return v3(a.x+b.x,a.y+b.y,a.z+b.z);}
static inline V3 sub3(V3 a,V3 b){return v3(a.x-b.x,a.y-b.y,a.z-b.z);}
static inline V3 mul3(V3 a,double s){return v3(a.x*s,a.y*s,a.z*s);}
static inline double dot3(V3 a,V3 b){return a.x*b.x+a.y*b.y+a.z*b.z;}
static inline V3 unit3(V3 v){double d=sqrt(dot3(v,v));return d?mul3(v,1./d):v;}
static inline V3 cross3(V3 a,V3 b){return v3(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);}
static inline double clampd(double x,double lo,double hi){return x<lo?lo:x>hi?hi:x;}
static inline double ease(double x){x=clampd(x,0,1);return x*x*(3.-2.*x);}
static void put3(float *p,V3 v){p[0]=(float)v.x;p[1]=(float)v.y;p[2]=(float)v.z;}
static void put4(float *p,float a,float b,float c,float d){p[0]=a;p[1]=b;p[2]=c;p[3]=d;}
typedef struct {
    V3 eye,forward,right,up;
    double sx,sy,shift;
    int ortho;
} Lens;
static Lens lens;
static void plane(int index,V3 n,V3 eye,double w) {
    double inv=1./sqrt(dot3(n,n));
    put3(planes+index*4,mul3(n,inv));
    planes[index*4+3]=(float)((w-dot3(eye,n))*inv+.0001);
}
static void projection(V3 eye,V3 front,V3 top,double span,double aspect,int ortho,double shift) {
    const double close=.012,far=24.;
    V3 f=unit3(front),r=unit3(cross3(f,top)),u=cross3(r,f);
    double sx=1./(span*aspect),sy=1./span;
    lens=(Lens){eye,f,r,u,sx,sy,shift,ortho};
    float *p=gpu_data;
    put3(p,eye);p[3]=(float)ortho;
    put3(p+4,r);p[7]=0;
    put3(p+8,u);p[11]=(float)shift;
    put3(p+12,f);p[15]=0;
    put4(p+16,sx,sy,(ortho?2:far+close)/(far-close),-(ortho?far+close:2*far*close)/(far-close));
    for(int i=0;i<2;i++){
        double k=i?-1.:1.,s=1.+k*shift;
        plane(i,add3(mul3(r,sx*k),mul3(f,1-ortho)),eye,ortho);
        plane(2+i,add3(mul3(u,sy*k),mul3(f,(1-ortho)*s)),eye,ortho*s);
    }
    plane(4,f,eye,-close);
    plane(5,mul3(f,-1),eye,far);
}
static V3 project_world(V3 world) {
    V3 t=sub3(world,lens.eye);
    double d=dot3(t,lens.forward),k=lens.ortho?1.:1./fmax(d,.012);
    return v3((1.+dot3(t,lens.right)*k*lens.sx)*screen_w*.5,
              (1.-lens.shift-dot3(t,lens.up)*k*lens.sy)*screen_h*.5,d);
}
#endif
