#ifndef EMBER_JAZZ_H
#define EMBER_JAZZ_H
// All music is generated from our note events. Fixed-point phase accumulators
// and exponential envelopes keep trig and pow out of the sample loop.
enum {RATE=48000, BLOCK_FRAMES=384, BAND_SIZE=52};
enum Instrument {UPRIGHT,PIANO,NYLON,VIBES,REED,BRUSH,RIDE,KICK,RIM};
typedef struct {uint16_t tick;uint8_t voice,key,gate,velocity;} Note;
_Static_assert(sizeof(Note)==6,"packed music event");
typedef struct {const Note *notes;int count,frames;double stride;} Chart;
typedef struct {
    uint32_t phase,step,mod,ratio,noise;
    float l,r,life,harmonics,attack,attack_rate,decay,color_decay,release,previous;
    int type,hold;
} Tone;
typedef struct {
    unsigned frame,offset,active;
    int song;
    Tone tones[BAND_SIZE];
    float early[2251],late[3283];
    unsigned left,right;
} Trio;
static Chart charts[COUNT(setlist)];
static uint32_t note_step[128];
static float sine_lut[4097];
static void build_trio(void){
    for(unsigned n=0;n<COUNT(charts);n++){
        char key[32];
        snprintf(key,sizeof key,"session%u",n);
        Asset a=asset(key);
        if(a.n<10 || (a.n-4)%6)fatal("Invalid chart");
        uint16_t head[2];memcpy(head,a.p,4);
        double stride=RATE*60./(96.*head[0]);
        charts[n]=(Chart){(const Note*)(a.p+4),(a.n-4)/6,(int)(head[1]*stride),stride};
    }
    for(int i=0;i<128;i++)note_step[i]=(uint32_t)(440.*exp2((i-69)/12.)*(4294967296./RATE));
    for(int i=0;i<=4096;i++)sine_lut[i]=(float)sin(i*TAU/4096.);
}
static inline float osc(uint32_t phase){
    uint32_t i=phase>>20;
    float u=(phase&0xfffff)*(1.f/1048576.f);
    return sine_lut[i]+u*(sine_lut[i+1]-sine_lut[i]);
}
static void start_song(Trio *b,int index){
    memset(b,0,sizeof *b);
    b->song=index;
}
static void trigger_note(Trio *b,const Note *n,double stride){
    // attack, body decay, overtone decay, release (s), output and pan
    static const float presets[][6]={
        {.0028f,.60f,.119f,.052f,.189f, .01f},
        {.0026f,.82f,.26f, .116f,.086f,-.22f},
        {.0019f,.48f,.19f, .081f,.092f, .26f},
        {.0022f,1.16f,.065f,.255f,.090f, .09f},
        {.035f, 1.45f,.26f,.081f,.089f,-.05f},
        {.0068f,.056f,.04f,.042f,.090f,-.25f},
        {.0007f,.080f,.035f,.064f,.072f, .31f},
        {.0009f,.053f,.026f,.043f,.125f, .04f},
        {.0005f,.022f,.009f,.017f,.110f, .19f},
    };
    unsigned at=b->active;
    if(at<BAND_SIZE)b->active++;
    else{
        at=0;
        for(unsigned j=1;j<b->active;j++)if(b->tones[j].life<b->tones[at].life)at=j;
    }
    int id=n->voice;
    const float *p=presets[id];
    uint32_t step=note_step[n->key];
    float intensity=p[4]*(n->velocity/100.f);
    const double ratios[]={2.003,2.004,3.001,4.018,0.,0.,2.321,1.,1.618};
    b->tones[at]=(Tone){.type=id,.step=step,
        .ratio=id==REED?499173u:(uint32_t)(step*ratios[id]),.noise=177+(n->tick+1)*77243u,
        .l=intensity*(1.f-p[5]),.r=intensity*(1.f+p[5]),
        .life=1.f,.harmonics=1.f,.hold=(int)(n->gate*stride),
        .attack_rate=1.f-expf(-1.f/(RATE*p[0])),.decay=expf(-1.f/(RATE*p[1])),
        .color_decay=expf(-1.f/(RATE*p[2])),.release=expf(-1.f/(RATE*p[3]))};
}
static void tone_add(Tone *a,float *out,unsigned count){
    uint32_t p=a->phase,q=a->mod;
    float env=a->life,fade=a->attack,h=a->harmonics;
    for(unsigned i=0;i<count;i++,out+=2){
        float sample=0.f;
        switch(a->type){
        case UPRIGHT:
            sample=osc(p)+(.30f+.32f*h)*osc(q)+.15f*osc(3*p)+.09f*h*osc(6*p);break;
        case PIANO:
            sample=osc(p)+(.11f+.18f*h)*osc(q)+h*(.084f*osc(p*3)+.042f*osc(p*7));break;
        case NYLON:
            sample=osc(p)+(.21f+.25f*h)*osc(p*2)+.14f*h*(osc(q)+.66f*osc(p*5));break;
        case VIBES:
            sample=osc(p)*(.95f+.045f*osc(q-p*4))+.36f*h*osc(q);break;
        case REED:{
            uint32_t u=p+(uint32_t)(int32_t)(85000000.f*(1.f-h)*osc(q));
            sample=osc(u)+.15f*osc(2*u)+.26f*osc(3*u)+.091f*osc(5*u);break;
        }
        case KICK:
            sample=osc(p);
            p+=(uint32_t)(5900000.f*h);break;
        default:{
            float v=(int32_t)random32(&a->noise)*(1.f/2147483648.f);
            float d=v-a->previous;
            a->previous=v;
            if(a->type==BRUSH)sample=(v-.72f*d)*.42f+.18f*d;
            else if(a->type==RIDE)sample=d*.28f+.12f*(osc(p*19)+osc(q*11));
            else sample=h*(v*.48f+osc(p*3)*.69f)+osc(q*2)*.30f;
            break;
        }}
        p+=a->step;q+=a->ratio;
        fade+=(1.f-fade)*a->attack_rate;
        sample*=env*fade;
        out[0]+=sample*a->l;
        out[1]+=sample*a->r;
        env*=a->hold-->0?a->decay:a->release;
        h*=a->color_decay;
        if(h<1.e-9f)h=0;
    }
    a->phase=p;a->mod=q;a->life=env;a->attack=fade;a->harmonics=h;
}
static void trio_out(Trio *b,float *stereo,unsigned frames){
    memset(stereo,0,frames*2*sizeof(float));
    const Chart *s=charts+b->song;
    unsigned k=0;
    while(k<frames){
        unsigned n=frames-k;
        while(b->offset<(unsigned)s->count){
            const Note *next=s->notes+b->offset;
            unsigned sample=(unsigned)round(next->tick*s->stride);
            if(sample>b->frame){
                if(n>sample-b->frame)n=sample-b->frame;
                break;
            }
            trigger_note(b,next,s->stride);
            b->offset++;
        }
        for(unsigned j=0;j<b->active;){
            Tone *a=b->tones+j;
            tone_add(a,stereo+k*2,n);
            if(a->life<.00012f)*a=b->tones[--b->active];
            else j++;
        }
        k+=n;b->frame+=n;
    }
    for(unsigned i=0;i<frames;i++,stereo+=2){
        float l=b->early[b->left],r=b->late[b->right];
        b->early[b->left]=stereo[0]+.34f*r+.11f*l;
        b->late[b->right]=stereo[1]+.33f*l+.09f*r;
        if(++b->left==COUNT(b->early))b->left=0;
        if(++b->right==COUNT(b->late))b->right=0;
        stereo[0]+=.142f*l+.054f*r;
        stereo[1]+=.135f*r+.061f*l;
    }
}
#endif
