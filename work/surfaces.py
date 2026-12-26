"""Tileable height-derived normals, roughness and wear. All maps are linear."""
import os
os.environ['OPENCV_IO_ENABLE_OPENEXR']='1'
import cv2 as cv, numpy as np
cv.setNumThreads(2)
rng=np.random.default_rng(4521)
out='app/assets/'
irr=cv.imread('work/floor.exr',cv.IMREAD_UNCHANGED)[:,:,:3]
irr=cv.bilateralFilter(irr.copy(),11,.32,3.5)
irr=cv.GaussianBlur(irr,(0,0),1.3)
cv.imwrite(out+'indirect.png',np.clip(np.sqrt(irr/2.8)*255,0,255).astype('uint8'))
N=2048
def noise(w,h):
    grid=rng.normal(0,1,(h,w)).astype('f')
    return cv.remap(grid,x*w/N,y*h/N,cv.INTER_CUBIC,borderMode=cv.BORDER_WRAP)
def tex(name,h,r,magnitude):
    dx=(np.roll(h,1,axis=1)-np.roll(h,-1,axis=1))*magnitude
    dy=(np.roll(h,-1,axis=0)-np.roll(h,1,axis=0))*magnitude
    image=np.dstack((r*255,127.5+127*dy,127.5+127*dx))
    cv.imwrite(out+name+'.png',np.clip(image,0,255).astype('uint8'))
def scratches(n,span,width):
    buf=np.zeros((N,N),np.uint8)
    for j in range(n):
        px,py=rng.uniform(0,N,2);a=rng.uniform(0,np.pi)
        m=rng.exponential(span)+2
        cv.line(buf,(int(px),int(py)),(int(px+np.sin(a)*m),int(py+np.cos(a)*m)),int(rng.uniform(40,232)),width,cv.LINE_AA)
    return cv.GaussianBlur(buf.astype('f')/255,(3,3),.62)
y,x=np.indices((N,N),dtype='f')
knot=noise(5,8)*21+noise(12,36)*4+noise(40,56)*1.7
line=noise(22,500)+.6*noise(60,1450)
phase=y+knot
pores=np.maximum(0,noise(320,1600)-1.28)
vessel=np.maximum(0,np.cos(phase*np.pi/9)+line*.23-.64)
scar=scratches(690,18,1)
grain=line*.16-pores*.5-vessel*.76-scar*.93+noise(960,1780)*.045
tex('walnut',grain,.39+.13*vessel+.09*pores+.12*scar+.045*noise(19,29)+.035*line,.39)
# quartersawn ash fibres for the cue, shaft length along U
ash=noise(12,350)*.64+noise(57,922)*.25+noise(6,36)*.32
swoop=np.cos((y+noise(3,9)*11)*np.pi/53)+.4*noise(12,48)
a=195+12*ash-22*np.maximum(0,swoop-.73)-24*pores+6*noise(305,756)
cv.imwrite(out+'ash.jpg',np.clip(a,0,255).astype('uint8'),[1,97])
N=1024
y,x=np.indices((N,N),dtype='f')
strands=np.cos((y+x)*np.pi*.5)*np.sin((x-y)*np.pi*.25)
nap=noise(820,1024)
wool=.18*strands+.16*nap+.18*noise(260,440)+.065*noise(48,68)
tex('worsted',wool,.72+.064*nap+.06*strands,.82)
scuffs=scratches(1740,6,1)
resin=noise(34,41)*.14+noise(440,570)*.06+noise(940,850)*.02
tex('polish',resin*.24-scuffs*.39,.27+resin*.145+.42*scuffs,.8)
# Cowhide grain ridges and the chalk powder.
seeds=np.ones((N,N),np.uint8)
seeds[rng.integers(0,N,5800),rng.integers(0,N,5800)]=0
dist=cv.distanceTransform(seeds,cv.DIST_L2,5)
d=cv.GaussianBlur(dist,(3,3),.88)
tex('hide',np.abs(d-dist)*-2+nap*.07,.48+.05*nap+.015*dist,.47)
