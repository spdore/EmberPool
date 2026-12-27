#ifndef EMBER_AUDIO_TEST_H
#define EMBER_AUDIO_TEST_H
// Offline rendering only. No system sound device or global mixer settings.
static void wave_header(FILE *f,uint32_t length){
    uint32_t head[]={0x46464952,length+36,0x45564157,0x20746d66,16,0x00020001,
        RATE,RATE*4,0x00100004,0x61746164,length};
    rewind(f);
    if(fwrite(head,sizeof head,1,f)!=1)fatal("Cannot write preview");
}
static void test_audio(LPWSTR args){
    int16_t pcm[2*BLOCK_FRAMES];
    double total=0.,start=now();
    int full=wcsstr(args,L"--complete")!=NULL;
    const wchar_t *preview=wcsstr(args,L"--preview=");
    int selected=preview?(int)wcstol(preview+10,NULL,10):-1;
    FILE *wav=NULL;
    mix_init();
    if(selected>=0&&selected<(int)COUNT(setlist)){
        wav=_wfopen(L"work/reports/radio-preview.wav",L"wb");
        if(!wav)fatal("Cannot open preview");
        wave_header(wav,0);
    }
    for(unsigned i=0;i<COUNT(setlist);i++){
        Chart chart=charts[i];
        unsigned length=full||i==(unsigned)selected?(unsigned)chart.frames:RATE*24;
        int peak=0;
        double energy=0.;
        for(int j=0;j<chart.count;j++){
            const Note *n=chart.notes+j;
            if((j && n[-1].tick>n->tick)||n->key>=128||n->voice>RIM||!n->velocity||!n->gate||n->tick*chart.stride>=chart.frames)
                fatal("Bad note %d/%u",j,i);
        }
        start_song(&mix.band,i);mix.music=0;radio.config=100;radio.song=i;
        unsigned n=0;
        for(;n<length;n+=BLOCK_FRAMES){
            mixer(pcm);
            if(wav && selected==(int)i && fwrite(pcm,sizeof pcm,1,wav)!=1)fatal("Preview write failed");
            for(unsigned j=0;j<COUNT(pcm);j++){
                int v=abs((int)pcm[j]);
                if(v>peak)peak=v;
                energy+=v*v;
            }
        }
        if(wav && selected==(int)i)wave_header(wav,n*4);
        double rms=sqrt(energy/(n*2))/32768.;
        if(peak>=32767||rms<.001||rms>.5)fatal("Invalid output %u peak %d rms %.4f",i,peak,rms);
        if(n>=(unsigned)chart.frames && radio.song!=(LONG)((i+1)%COUNT(setlist)))fatal("End transition %u",i);
        log_line("Song %2u   %.1f sec   %4d events  peak %.3f   RMS %.3f",i+1,n/(double)RATE,chart.count,peak/32768.,rms);
        total+=n/(double)RATE;
    }
    if(wav)fclose(wav);
    radio.config=(100<<7)|(1<<15);mix.music=0;
    for(int id=0;id<=CLICK;id++){
        begin_sound((CueEvent){id,1,0,.98f,.3f});mixer(pcm);
        double energy=0.;
        for(unsigned i=0;i<COUNT(pcm);i++)energy+=abs((int)pcm[i]);
        if(!energy)fatal("Silent effect %d",id);
        mix.n=0;
    }
    memset(pcm,0x7e,sizeof pcm);mixer(pcm);
    for(unsigned i=0;i<COUNT(pcm);i++)if(pcm[i])fatal("Mute check failed");
    double elapsed=now()-start;
    log_line("Audio passed: %zu tracks, %.2f sec stereo in %.3f sec, %.2f%% of one core",COUNT(setlist),total,elapsed,100.*elapsed/total);
}
#endif
