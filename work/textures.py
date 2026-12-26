from pathlib import Path
import os
FONT_ROOT = Path(os.environ.get('WINDIR', '')) / 'Fonts'
from PIL import Image,ImageDraw,ImageFont
import numpy as np, math,random
rng=np.random.default_rng(42)
random.seed(22)
root='app/assets/'
N=2048
def field(w,h):
    src=rng.normal(size=(h,w)).astype('f')
    return np.asarray(Image.fromarray(np.tile(src,(3,3))).resize((N*3,N*3),Image.Resampling.BICUBIC).crop((N,N,N*2,N*2)))
def out(t,n):
    Image.fromarray(np.clip(t,0,255).astype('uint8')).save(root+n+'.jpg',quality=94)
y,x=np.indices((N,N),dtype='f')
grain=field(4,10)*15+field(9,45)*4+field(26,113)*1.8
groove=np.sin((y+grain)*math.pi*2/37)
t=147+14*field(7,24)+13*field(8,100)+13*field(17,440)+10*field(60,1200)+field(740,2048)*5-24*np.exp(-((groove+.3)*4)**2)+11*groove
out(t,'oak')
t=177+field(7,7)*3+field(128,128)*3+field(500,500)*4+field(N,N)*9+np.cos((x+y)*math.pi/2)*5+np.sin((x-y)*math.pi/2)*4
out(t,'linen')
out(148+field(6,6)*9+field(24,24)*6+field(200,200)*6+field(900,900)*9+field(N,N)*8,'plaster')
# Portrait prints for the lounge
for k in range(3):
    I=Image.new('RGB',(768,1024),['#b86236','#15434a','#ae8a58'][k])
    d=ImageDraw.Draw(I)
    def word(x,y,s,size,font='BOD_B',fill='#eee1bb'):
        d.text((x,y),s,font=ImageFont.truetype(str(FONT_ROOT / (font+'.ttf')),size),fill=fill,anchor='mm')
    d.rectangle((26,26,741,997),outline='#efd3a3',width=4)
    d.ellipse((100,220,668,788),fill=['#e7be77','#dca564','#903c28'][k])
    for i in range(13):
        d.line((40,638+i*17,728,638+i*17),fill='#221d1b',width=6)
    d.polygon([(82,874),(650,194),(675,204)],fill='#edd5a2')
    d.ellipse((178,318,590,730),fill='#181b19')
    d.ellipse((307,365,506,564),fill='#f7ecc6')
    word(406,457,str([8,3,9][k]),172,'bahnschrift','#171d1a')
    word(384,128,['Billiards','Nocturne','The Break'][k],130)
    word(384,928,'E M B E R    •    C L U B',38,'GARA')
    I=Image.fromarray(np.clip(np.array(I).astype(float)+rng.normal(0,7,(1024,768,1)),0,255).astype('uint8'))
    I.save(root+f'print{k}.jpg',quality=92)
I=Image.new('RGBA',(512,512))
d=ImageDraw.Draw(I)
d.ellipse((6,6,506,506),fill='#132d2b',outline='#e6b979',width=21)
d.ellipse((99,99,413,413),fill='#f5e8c9')
d.text((256,239),'8',font=ImageFont.truetype(str(FONT_ROOT / 'bahnschrift.ttf'),278),fill='#122623',anchor='mm')
I.save(root+'pool.ico',sizes=[(v,v) for v in (16,24,32,48,64,128,256)])
