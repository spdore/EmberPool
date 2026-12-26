import random
from math import cos, pi, sin


def build(block, turn, ring, shelf_bottle):
    random.seed(618)

    def spindle(m, x, y, z, r, height, n=40):
        turn(m, x, y, z, [(0, 0), (0, r), (height, r), (height, 0)], n)

    gold='brass'
    dark='ebony'
    oak='walnut'
    # Deep panelled bar and brass kick rail
    block(oak,0,-.28,-3.99,6.35,1,.68,.024)
    block(dark,0,-.70,-3.99,6.48,.16,.77,.02)
    block(dark,0,.255,-3.99,6.64,.108,.98,.032)
    block(gold,0,.22,-3.99,6.61,.018,.982)
    block('marble',0,.317,-3.99,6.58,.052,.939,.014)
    for i in range(135):
        block(oak,-3.15+i*.047,-.255,-3.638,.034,.745,.052,.012)
    block(gold,0,-.553,-3.47,6.22,.039,.039,.014)
    for i in range(-3,4):
        block(gold,i,-.553,-3.583,.033,.035,.245)
        # Turned pedestal stools
        x=i*.88;z=-3.02+random.uniform(-.065,.065)
        turn(dark,x,-.78,z,[(0,0),(0,.248),(.018,.25),(.037,.233),(.06,.145),(.095,.065),(.13,.05),(.63,.05),(.67,.133),(.683,0)])
        ring(gold,x,-.75,z,.229,.012)
        ring(gold,x,-.46,z,.187,.014)
        for y in [-.67,-.457,-.17]:spindle(gold,x,y,z,.061,.038)
        for a in (0,pi/2,pi,pi*1.5):
            block(gold,x+cos(a)*.11,-.46,z+sin(a)*.11,.018+abs(cos(a))*.14,.021,.018+abs(sin(a))*.14)
        turn('oxblood',x,-.123,z,[(0,0),(0,.196),(.01,.217),(.05,.227),(.088,.22),(.105,.19),(.116,.116),(.12,0)])
        ring(gold,x,-.107,z,.219,.005)
        ring('oxblood',x,-.047,z,.224,.0028)
        ring('oxblood',x,-.095,z,.226,.0023)
    # Back bar display
    block(dark,0,.54,-4.98,7.76,2.63,.21)
    for i in range(-3,4):
        x=i*1.055
        block('mirror',x,1.106,-4.855,.948,1.49,.045)
        for j in range(3):
            h=.367+j*.494
            block(oak,x,h,-4.716,1.033,.052,.355)
            block(gold,x,h,-4.529,1.011,.022,.024)
            block('light',x,h+.037,-4.785,.963,.014,.023)
            for k in range(8):
                if random.random()<.12:continue
                bx=x+(k-3.5)*.114+random.uniform(-.01,.01);bz=-4.67+random.uniform(-.033,.033)
                r=random.uniform(.032,.051);height=random.uniform(.226,.394);base=h+.028
                glass=random.choice(['rum','rum','gin','wine','ale'])
                shoulder={'wine':.65,'gin':.58,'ale':.54}.get(glass,.62)
                band=random.choice(['label','charcoal','vermilion','label'])
                code=(i*3+k+5*j+{'charcoal':9,'vermilion':2,'label':4}[band])%16
                foil=random.choice([gold,'vermilion',dark])
                shelf_bottle(bx,base,bz,r,height,shoulder,glass,foil,code,.11*sin(bx*23+j))
        for j in (-1,1):
            bx=x+j*.51
            block(oak,bx,1.075,-4.68,.07,1.66,.4)
            block(gold,bx,1.075,-4.47,.016,1.66,.011)
    block(oak,0,1.969,-4.697,7.63,.213,.555,.022)
    block(gold,0,1.888,-4.402,7.66,.024,.036)
    for i in (-2,-1,0,1,2):
        x=i*1.35
        spindle(dark,x,1.45,-3.794,.008,1.57)
        spindle(gold,x,1.331,-3.794,.037,.152)
        turn('shade',x,1.164,-3.794,[(0,0),(.006,.086),(.02,.12),(.049,.136),(.102,.137),(.156,.106),(.188,.051),(.19,0)])
        ring(gold,x,1.251,-3.794,.14,.005)
    for x in (-2.13,2.13):
        spindle(gold,x,.34,-3.87,.06,.42)
        for k in range(-2,3):
            bx=x+k*.092
            block(gold,bx,.702,-3.87,.101,.068,.075,.016)
            block(gold,bx,.685,-3.8,.023,.073,.095)
            spindle(dark,bx,.721,-3.81,.017,.131)
    # Channel-back booth seating
    for side in (-1,1):
        x=side*4.425
        block(dark,x,-.588,.65,.956,.39,6.51,.018)
        for j in range(52):
            block('oxblood',x+side*.285,.031,-2.54+j*.125,.27,1.09,.124,.06)
        for j in range(8):
            block('oxblood',x-side*.123,-.363,-2.21+j*.812,.682,.185,.806,.057)
        for j in range(4):
            bx=x-side*.8;z=-1.84+j*1.59
            spindle(dark,bx,-.78,z,.221,.043)
            spindle(gold,bx,-.759,z,.042,.677)
            spindle(oak,bx,-.079,z,.39,.069,48)
            ring(gold,bx,-.037,z,.39,.007)
            spindle(gold,bx,-.01,z,.067,.021)
            spindle('shade',bx,.011,z,.042,.119)
            ring(gold,bx,.131,z,.041,.004)
    # New cut crystal service, cocktail tools, rail lighting and panel details
    def tumbler(x,y,z,r=.036,fill=True):
        turn('crystal',x,y,z,[(0,0),(0,r*.94),(.01,r),(.092,r*1.09),(.096,r*1.05),(.094,r*1.01),(.016,r*.92),(.015,0)],56)
        if fill:spindle('scotch',x,y+.014,z,r*.97,.036,48)
        for a in (0.008,.012,.089,.094):ring('silver',x,y+a,z,r*(1.06 if a>.06 else .98),.00084)
        if fill:
            for i in range(2):block('ice',x+(-1)**i*.012,y+.052,z,.021,.019,.025,.004)
    def shaker(x,y,z):
        turn('silver',x,y,z,[(0,0),(0,.033),(.004,.034),(.14,.047),(.153,.047),(.17,.044),(.19,.024),(.22,.025),(.223,.018),(.224,0)])
        for a in [.143,.15]:ring(gold,x,y+a,z,.047,.002)
    for x in [-2.72,-1.19,1.12,2.77]:
        block('oxblood',x,.346,-3.783,.67,.008,.284,.003)
        for i in (-1,1):
            spindle('ebony',x+i*.118,.351,-3.726,.065,.005)
            tumbler(x+i*.118,.356,-3.726,fill=i>0)
        shaker(x,.351,-3.826)
        spindle(gold,x+.247,.352,-3.836,.042,.112)
        for j in range(7):spindle('charcoal',x+.218+j*.009,.432,-3.823-.025*(j%3),.003,.113+random.random()*.031,8)
    for i in [-1,1]:
        for j in range(4):
            x=i*3.626;z=-1.84+j*1.59
            for a in (-1,1):
                spindle('ebony',x,-.009,z+a*.233,.063,.006)
                tumbler(x,-.003,z+a*.233)
            for k in range(4):
                spindle(gold,x+.068*cos(k*pi/2),.002,z+.068*sin(k*pi/2),.002,.139,10)
            ring('brass',x,.139,z,.068,.003)
    for k in range(-3,4):
        x=k*1.055
        for j in range(-3,4):
            # inverted wine glasses hanging below the canopy
            xx=x+j*.123
            turn('crystal',xx,1.637,-4.365,[(0,.031),(.003,.032),(.049,.044),(.073,.035),(.09,.008),(.092,.003),(.191,.003),(.199,.03),(.202,.032),(.204,0)],48)
            ring('silver',xx,1.638,-4.365,.031,.0011)
        block('brass',x,1.85,-4.407,1.04,.021,.173)
        block('light',x,1.821,-4.477,.887,.008,.019,.002)
    for i in [-1,1]:
        for j in range(52):
            for y in [-.185,.03,.245,.46]:
                spindle('brass',i*4.545,y,-2.54+j*.125,.007,.014,8)
    for y in [.156,-.648]:
        block('brass',0,y,-3.587,6.372,.012,.014,.003)
    block('light',0,.19,-3.588,6.32,.008,.011,.003)
