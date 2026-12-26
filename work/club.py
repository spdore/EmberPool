from pathlib import Path
import os
FONT_ROOT = Path(os.environ.get('WINDIR', '')) / 'Fonts'
from PIL import Image,ImageFilter,ImageFont,ImageDraw,ImageChops
import numpy as np,math
from math import sin,cos,pi
root='app/assets/'
S=3
rng=np.random.default_rng(888)
def font(name,size):
 return ImageFont.truetype(str(FONT_ROOT / (name+'.ttf')),round(size*S))
def new(w,h):
 global W,H,I,X,Y
 W,H=w*S,h*S
 I=Image.new('RGBA',(W,H))
 Y,X=np.indices((H,W),dtype='f')/S
def save(name):
 I.save(root+name+'.png',compress_level=6)
def mask():
 return Image.new('L',(W,H))
def pt(x,y):return (round(x*S),round(y*S))
def poly(points):
 m=mask();ImageDraw.Draw(m).polygon([pt(*p) for p in points],fill=255);return m
def oval(x,y,r,ry=None):
 ry=r if ry==None else ry
 m=mask();ImageDraw.Draw(m).ellipse([pt(x-r,y-ry),pt(x+r,y+ry)],fill=255);return m
def rgb(col):return np.array(bytes.fromhex(col).hex() and list(bytes.fromhex(col)),dtype='f')
def pigment(m,colors,t,noise=0,bevel=0):
 t=np.clip(t,0,1)*(len(colors)-1)
 buf=np.zeros((H,W,3),dtype='f')
 for n,col in enumerate(colors):buf+=np.maximum(0,1-abs(t-n))[:,:,None]*rgb(col)
 if noise:buf+=rng.normal(0,noise,(H,W,1))
 if bevel:
  h=np.asarray(m.filter(ImageFilter.GaussianBlur(S*bevel*.42)),dtype='f')
  b=(np.roll(h,round(S*bevel),0)-np.roll(h,-round(S*bevel),0))*.36
  buf-=b[:,:,None]
 I.paste(Image.fromarray(np.clip(buf,0,255).astype('uint8')),(0,0),m)
def fill(m,col):I.paste('#'+col,(0,0,W,H),m)
gold=['7e4720','fff6bd','dfa158','80501f','f9cf84','fff1bc','99632a']
dark=['080f0d','18332c','0d2621','071a16','030c0a']
def metal(m,b=.7,t=None):
 if t is None:t=(Y*S/H)*.89+.045*sin(.1)+.058*np.cos(X*.056+Y*.022)
 pigment(m,gold,t,6,b)
def leather(m):
 pigment(m,dark,Y*S/H,5,1)
def line(points,width=1,col='dbb36d'):
 ImageDraw.Draw(I).line([pt(*p) for p in points],fill='#'+col,width=max(1,round(S*width)),joint='curve')
def dot(x,y,r,c):fill(oval(x,y,r),c)
def gem(x,y,r,c):
 dot(x,y,r,'130b07');dot(x,y,r*.85,'9e612c');dot(x,y,r*.68,c);dot(x-r*.26,y-r*.27,r*.27,'ffefbf')
def ink(x,y,text,face,size,anchor='mm',stroke=0):
 m=mask();ImageDraw.Draw(m).text(pt(x,y),text,255,font(face,size),anchor=anchor,stroke_width=round(S*stroke),stroke_fill=255)
 return m
def lozenge(x,y,w,h,c):
 fill(poly([(x-w,y),(x,y-h),(x+w,y),(x,y+h)]),c)
def medallion(x,y,r):
 u=(X-x)/r;v=(Y-y)/r
 t=(np.sin(np.arctan2(v,u)*3+.33)+1)*.5
 fill(oval(x,y,r),'0d0805')
 metal(oval(x,y,r-1),.8,t)
 fill(oval(x,y,r-4),'422513')
 metal(oval(x,y,r-5),.6,t)
 leather(oval(x,y,r-6.4))
def ball(x,y,r,base='15171c',num=False):
 u=(X-x)/r;v=(Y-y)/r;d=np.sqrt(u*u+v*v)
 m=oval(x,y,r)
 n=np.sqrt(np.maximum(.0,1-d*d))
 light=np.clip(.42-u*.2-v*.65,.02,1)
 c=rgb(base)*light[:,:,None]
 def hi(x,y,w,h):return np.exp(-((u-x)**2/w**2+(v-y)**2/h**2))
 c+=((hi(-.38,-.69,.55,.17)*93+hi(.71,-.52,.11,.45)*111+hi(.12,.79,.54,.12)*50+hi(-.23,-.66,.22,.07)*178+np.exp(-n*11)*129)[:,:,None])*[1,.94,.78]
 I.paste(Image.fromarray(np.clip(c,0,255).astype('uint8')),(0,0),m)
 if num:
  pigment(oval(x,y,r*.536),['fffef4','fff5d4','c6a977'],(v+.5),1,.3)
  fill(ink(x,y-r*.015,'8','bahnschrift',r*.95,stroke=.012*r),'111112')
def wing(x,y,side):
 for j in range(5):
  z=x+side*(89-j*12);p=y+j*6
  metal(poly([(x,p+1),(z,p-8),(z-side*10,p-3),(x,p+4)]),.45)
def plaque(w,h,i=0,d=8):
 x=i;y=i
 return poly([(x+d,y),(w-x-d,y),(w-x-d*.65,y+d*.62),(w-x,y+d),(w-x,h-y-d),(w-x-d*.65,h-y-d*.62),(w-x-d,h-y),(x+d,h-y),(x+d*.65,h-y-d*.62),(x,h-y-d),(x,y+d),(x+d*.65,y+d*.62)])
# Gold-leaf calligraphy and a cue-and-wing maker's mark
new(536,286)
cx=268
for a in [-1,1]:
 wing(cx+27*a,35,a)
 x=cx+a*51
 fill(poly([(x-2,77),(x+2,80),(cx-a*48,3)]),'ebc987')
 line([(cx+a*43,71),(cx+a*48,75)],4,'91622b')
 for j in range(10):
  ang=.13+j*.127
  line([(cx+a*36*sin(ang),46-36*cos(ang)),(cx+a*(42+j%2*5)*sin(ang),46-(42+j%2*5)*cos(ang))],.9,'d5aa62')
medallion(268,44,32);ball(268,44,24,'13161a',True)
lozenge(268,79,3,6,'ffdb94')
for j,ch in enumerate('余烬台球'):
 m=ink(86+j*120,154+[2,-2,4,-3][j],ch,'STXINGKA',135,stroke=.55)
 shade=m.filter(ImageFilter.MaxFilter(11));fill(ImageChops.offset(shade,1,6),'392011')
 t=(Y-83)/141
 pigment(m,['b88041','ffeca1','fff8d3','fbda8f','dfa349','f6ce7b','9c6129'],t,14,1.2)
for a in [-1,1]:
 line([(cx+a*158,244),(cx+a*233,244)],1)
 lozenge(cx+a*161,244,7,2,'ffda91')
 line([(cx+a*152,248),(cx+a*218,248)],.4)
letters='EMBER   BILLIARDS'
for j,ch in enumerate(letters):
 fill(ink(cx+(j-(len(letters)-1)/2)*17,245,ch,'BASKVILL',19),'f3d69e')
save('crest')
for active in [0,1]:
 new(360,72)
 def arrow(i):
  return poly([(i,36),(i+24,6+i*.5),(336-i,6+i*.5),(360-i,36),(336-i,66-i*.5),(i+24,66-i*.5)])
 fill(arrow(0),'120a06')
 metal(arrow(2),.6)
 fill(arrow(4),'17100a')
 if active:pigment(arrow(6),['b97a3a','ffe8ac','dfa852','b27332'],Y/72,7,1)
 else:leather(arrow(6))
 for a in [-1,1]:
  x=180+a*151
  for k in range(3):
   line([(x-k*a*4,23+k*4),(x+a*11-k*a*4,36),(x-k*a*4,49-k*4)],1.5 if k==0 else .67,'553219' if active else 'd1a765')
  line([(180+a*116,13),(180+a*141,13),(180+a*151,23)],.72,'563717' if active else 'cfa65c')
  line([(180+a*116,59),(180+a*141,59),(180+a*151,49)],.72,'563717' if active else 'cfa65c')
 save('choice'+str(active))
new(64,64);ball(32,32,27,'151613',True);save('eight')
new(64,64)
for x,y in [(32,17),(17,43),(47,43)]:ball(x,y,15,'fc1218')
save('reds')
# Score register
new(492,98)
for a in [-1,1]:
 x=246+a*204
 for j in range(3):
  metal(poly([(x,10+j*14),(x+a*(41-j*7),10+j*14),(x+a*(34-j*7),21+j*14),(x,21+j*14)]))
metal(plaque(492,98,0,0) if False else poly([(30,1),(462,1),(462,54),(443,73),(49,73),(30,54)]),1.3)
for i,col in [(3,'352516'),(5,'b78647'),(6,'0f201c')]:
 p=poly([(30+i,1+i),(462-i,1+i),(462-i,54-i/2),(443-i,73-i),(49+i,73-i),(30+i,54-i/2)])
 if i==6:leather(p)
 else:fill(p,col)
for a in [-1,1]:
 for j in [0,1]:
  x=246+a*205
  gem(x,14+j*38,3.1,'835424')
 x=246+a*77
 for w,h,c in [(102,55,'442712'),(99,53,'ca9853'),(96,50,'040605')]:
  fill(poly([(x-w/2,36-h/2),(x+w/2,36-h/2),(x+w/2,36+h/2),(x-w/2,36+h/2)]),c)
 for j in [-1,0,1]:
  x1=x+j*31
  p=poly([(x1-14,13),(x1+14,13),(x1+14,59),(x1-14,59)])
  pigment(p,['42382c','1c1a15','10100e','29241f','171512'],(Y-13)/46,2,.65)
  line([(x1-14,36),(x1+14,36)],1.5,'070504')
  line([(x1-14,37),(x1+14,37)],.43,'71634a')
medallion(246,39,35)
for a in [-1,1]:
 for i in range(3):
  line([(246+a*(29-i*6),60+i*4),(246,85+i*4)],1,'ce9d5f')
lozenge(246,85,6,10,'bd8643');lozenge(246,85,3,7,'ffe4a0')
save('score')
for r,name in [(64,'spinrim'),(40,'button'),(52,'strike')]:
 new(r*2,r*2)
 medallion(r,r,r)
 if name=='spinrim':
  for j in range(48):
   a=j*pi/24
   line([(r+cos(a)*(r-9),r+sin(a)*(r-9)),(r+cos(a)*(r-12-j%2*0-4*(j%4==0)),r+sin(a)*(r-12-4*(j%4==0)))],1.4 if j%4==0 else .7)
  ball(r,r,44,'fff6d9')
 elif name=='strike':
  for j in range(60):
   a=j*pi/30
   line([(r+cos(a)*(r-8),r+sin(a)*(r-8)),(r+cos(a)*(r-11),r+sin(a)*(r-11))],.65)
  ball(63,40,14,'fff9e8')
  pigment(poly([(22,75),(29,82),(52,54),(50,52)]),gold,Y/94,2,.7)
  for a in [.27,.78,1.28]:
   line([(63+18*cos(a),40-18*sin(a)),(63+25*cos(a),40-25*sin(a))],2)
 else:
  for j in range(4):
   a=j*pi/2
   lozenge(40+cos(a)*30,40+sin(a)*30,2,2,'e0b261')
 save(name)
new(396,64)
metal(plaque(396,64,0,12),1.15)
fill(plaque(396,64,3,11),'432913');leather(plaque(396,64,4,11))
for i in range(41):
 x=81+6.75*i
 line([(x,11),(x,17-2*(i%4!=0)+3*(i%8==0))],1,'dcb77e')
 line([(x,53),(x,49+1*(i%4!=0))],.85,'b58950')
for x in [10,73]:
 lozenge(x,32,3,5,'e6c079')
line([(81,24),(351,24)],1,'a26a34');line([(81,41),(351,41)],1,'f5d996')
line([(81,32),(351,32)],15,'0d0905')
save('gauge')
new(156,90)
for j in range(17):
 a=math.radians(j*5)
 r=70 if j%4==0 else 75
 line([(119-82*cos(a),81-82*sin(a)),(119-r*cos(a),81-r*sin(a))],1.7 if j%4==0 else 1,'f6d592')
for j in range(82):
 a=math.radians(j);b=math.radians(j+1)
 line([(119-85*cos(a),81-85*sin(a)),(119-85*cos(b),81-85*sin(b))],1,'dfb577')
line([(25,82),(137,82)],1.5,'e2b364')
ball(133,73,9,'fff4d8')
save('angle')
