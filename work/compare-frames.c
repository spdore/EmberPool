// Compare the BMP frame buffer captures from --test. RGB error in display
// codes, luminance SSIM on 8x8 tiles, high frequency contrast in the image.
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
typedef struct {int w,h;uint8_t *p;} Frame;
static Frame load(const char *prefix,const char *name) {
    char path[512];
    snprintf(path,sizeof path,"work/native/%s%s.bmp",prefix,name);
    FILE *file=fopen(path,"rb");
    if(!file){fprintf(stderr,"Missing %s\n",path);exit(2);}
    Frame a;
    fseek(file,18,SEEK_SET);
    if(fread(&a.w,4,1,file)!=1||fread(&a.h,4,1,file)!=1||a.w<=0||a.w>8000||a.h<=0||a.h>5000)exit(2);
    fseek(file,54,SEEK_SET);
    a.p=malloc((size_t)a.w*a.h*4);
    if(!a.p||fread(a.p,4,a.w*a.h,file)!=(unsigned)(a.w*a.h))exit(2);
    fclose(file);
    return a;
}
static double y(const uint8_t *p){return (19*p[0]+183*p[1]+54*p[2])*(1./256.);}
int main(int argc,char **argv) {
    if(argc<4)return 2;
    for(int i=3;i<argc;i++){
        Frame a=load(argv[1],argv[i]),b=load(argv[2],argv[i]);
        if(a.w!=b.w||a.h!=b.h)return 3;
        int n=0,e=0,ex=0,over=0;
        double s=0.,ss=0.,ssim=0.,aa=0.,bb=0.;
        for(int z=0;z<a.h;z+=8)for(int x=0;x<a.w;x+=8){
            double l=0,r=0,ll=0,rr=0,lr=0;
            int u=0;
            for(int j=z;j<z+8 && j<a.h;j++)for(int k=x;k<x+8 && k<a.w;k++){
                int off=(j*a.w+k)*4;
                const uint8_t *p=a.p+off,*q=b.p+off;
                int mx=0;
                for(int c=0;c<3;c++){
                    int d=abs(p[c]-q[c]);
                    s+=d;ss+=d*d;
                    if(d>mx)mx=d;
                }
                e+=mx>0;over+=mx>15;if(mx>ex)ex=mx;
                double f=y(p),g=y(q);
                if(k>0){aa+=fabs(f-y(p-4));bb+=fabs(g-y(q-4));}
                if(j>0){aa+=fabs(f-y(p-4*a.w));bb+=fabs(g-y(q-4*a.w));}
                l+=f;r+=g;ll+=f*f;rr+=g*g;lr+=f*g;u++;
            }
            l/=u;r/=u;ll=ll/u-l*l;rr=rr/u-r*r;lr=lr/u-l*r;
            ssim+=(2*l*r+6.5025)*(2*lr+58.5225)/((l*l+r*r+6.5025)*(ll+rr+58.5225));
            n++;
        }
        double count=(double)a.w*a.h;
        printf("%-13s %7d px   %.3f MAE %5.2f dB  SSIM %.5f contrast %.3f  >15 %.3f%% max %d\n",
          argv[i],e,s/(3*count),ss==0?999.:10*log10(65025.*3.*count/ss),ssim/n,bb/aa,over*100./count,ex);
        free(a.p);free(b.p);
    }
    return 0;
}
