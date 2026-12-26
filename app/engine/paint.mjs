import { cellarPrint } from '../cellar.mjs'
export function painted(w,h,draw){
  const surface=document.createElement('canvas')
  surface.width=w
  surface.height=h
  draw(surface.getContext('2d'),w,h)
  return surface
}

function random(seed) {
  let value=seed
  return ()=> {
    value=(Math.imul(1664525,value)+1013904223)>>>0
    return value/4294967296
  }
}
export function scratches() {
  const rand=random(4558723)
  return painted(2048,2048,c=>{
    c.fillStyle='black'
    c.fillRect(0,0,2048,2048)
    for(let i=0;i<5800;i++) {
      const x=rand()*2048,y=rand()*2048,a=rand()*Math.PI
      const d=-Math.log(.00001+rand())*(i<690?18:8)+2
      c.lineWidth=i<690?1:1.35
      c.globalAlpha=.13+rand()*.78
      c.strokeStyle=i<690?'#f00':'#0f0'
      c.beginPath()
      c.moveTo(x,y)
      c.lineTo(x+Math.sin(a)*d,y+Math.cos(a)*d)
      c.stroke()
    }
  })
}
export function numbers(){
  return painted(1536,1536,c=>{
    c.fillStyle='#fff'
    c.fillRect(0,0,1536,1536)
    c.fillStyle='#0d0d0f'
    c.textAlign='center'
    c.textBaseline='middle'
    for(let i=1;i<=15;i++) {
      const x=((i-1)%4)*384+192,y=Math.floor((i-1)/4)*384+192
      c.font='bold '+(i<10?222:180)+'px Arial, sans-serif'
      c.fillText(String(i),x,y+11)
      if(i===6||i===9)c.fillRect(x-48,y+105,96,10)
    }
  })
}
export const labels=()=>painted(2048,2048,cellarPrint)

// Posters share an atlas with the night windows and both signs. Keep the
// portrait prints at their original dimensions, with a gutter for filtering.
export function artwork(){
  const rand=random(845)
  return painted(3200,1600,c=>{
    c.textAlign='center'
    c.textBaseline='middle'
    for(let i=0;i<3;i++) {
      c.save()
      c.translate(i*800+16,16)
      c.fillStyle=['#b86236','#15434a','#ae8a58'][i]
      c.fillRect(0,0,768,1024)
      c.strokeStyle='#efd3a3'
      c.lineWidth=4
      c.strokeRect(26,26,715,971)
      function disc(x,y,r,color) {
        c.fillStyle=color
        c.beginPath()
        c.arc(x,y,r,0,Math.PI*2)
        c.fill()
      }
      disc(384,504,284,['#e7be77','#dca564','#903c28'][i])
      c.fillStyle='#221d1b'
      for(let j=0;j<13;j++)c.fillRect(40,638+j*17,688,6)
      c.fillStyle='#edd5a2'
      c.beginPath()
      c.moveTo(82,874)
      c.lineTo(650,194)
      c.lineTo(675,204)
      c.fill()
      disc(384,524,206,'#181b19')
      disc(406,465,100,'#f7ecc6')
      c.fillStyle='#171d1a'
      c.font='bold 172px Bahnschrift, sans-serif'
      c.fillText([8,3,9][i],406,476)
      c.fillStyle='#eee1bb'
      c.font='bold 123px Georgia,serif'
      c.fillText(['Billiards','Nocturne','The Break'][i],384,128,656)
      c.font='38px Georgia,serif'
      c.fillText('E M B E R    •    C L U B',384,928)
      c.restore()
    }
    c.save()
    c.translate(2416,16)
    c.fillStyle='#202e46'
    c.fillRect(0,0,768,1024)
    for(let i=0;i<370;i++){
      c.fillStyle=['#a3d1f5','#ec9d51','#7481b4','#ffe2ad'][i%4]
      c.globalAlpha=rand()
      c.fillRect(rand()*740,Math.sqrt(rand())*994,rand()*22,18)
    }
    c.restore()
    c.fillStyle='#fbd798'
    c.font='italic 242px Georgia,serif'
    c.fillText('Ember',1040,1262)
    c.font='55px Georgia,serif'
    c.fillText('B  I  L  L  I  A  R  D  S',1040,1434)
    c.fillRect(362,1430,253,3)
    c.fillRect(1461,1430,253,3)
    c.font='80px Georgia,serif'
    c.fillText('E M B E R',2576,1232)
    c.fillStyle='#143047'
    c.fillRect(2192,1370,768,192)
    c.fillStyle='#eed7a1'
    c.font='bold 102px Georgia,serif'
    c.fillText('Ember',2576,1447)
    c.font='32px Georgia,serif'
    c.fillText('C  U  E     C  H  A  L  K',2576,1524)
  })
}
