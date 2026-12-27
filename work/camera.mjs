import test from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../app/game.mjs'
import { resetLens, zoomLimits, zoomMap } from '../app/aim.mjs'
import { onTable, pick, project, projection, rig, writeCamera } from '../app/engine/camera.mjs'
import { cueOccluders } from '../app/engine/cue.mjs'

test('cue fade retains projected neighbours on the tapered shaft, including slot 21',()=>{
  const d=new Float32Array(304)
  let seed=4792,checked=0
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296
  for(const top of [false,true]){
    writeCamera(d,projection([0,0,0],[0,0,1],[0,1,0],.52,16/9,top))
    d[22]=.028575
    d[32]=22
    d.set([-.05,0,.6,1,.05,0,.9,1],24)
    d.set([0,0,1,.02],40+4*21)
    d.set([0,0,.4,.02],40)
    d.set([1,0,1,.02],44)
    assert.equal(cueOccluders(d),1<<21)
    d[26]=d[30]=.17
    assert.equal(cueOccluders(d),-1)
    d.fill(0,40)
    for(let i=0;i<16000;i++){
      const x=random()-.5,y=random()-.5,z=random()*1.9-.35
      const a=random()*6.283,b=random()*2-1,r=1.47*Math.sqrt(1-b*b)
      d.set([x,y,z,1,x+r*Math.cos(a),y+r*Math.sin(a),z+1.47*b,1],24)
      const t=random(),angle=random()*6.283,radius=.016*random()
      const px=x+(d[28]-x)*t+radius*Math.sin(angle)
      const py=y+(d[29]-y)*t+radius*Math.cos(angle)
      const pz=z+(d[30]-z)*t+.016*(random()*2-1)
      if(pz<.19)continue
      const q=pz+.01+2*random(),k=top?1:q/pz
      const slot=i%22,at=40+slot*4
      d.set([px*k+.04228*Math.cos(a),py*k+.04228*Math.sin(a),q,d[22]],at)
      const mask=cueOccluders(d)
      assert(mask>=0 && (mask&(1<<slot)))
      d[at+3]=0
      checked++
    }
  }
  assert(checked>20000)
})

for(const sn of [false,true]) {
  const name=sn?'snooker':'eight ball'
  test(name+' locked aim keeps the lens stable without changing the stroke',()=>{
    const g=new Game(sn),update=rig()
    const s={phase:'aim',aim:Math.PI-.01,lockAim:true}
    resetLens(s)
    const view=()=>{
      s.snap=true
      const data=new Float32Array(20)
      writeCamera(data,update(g,s,1/60,16/9))
      return data
    }
    const first=view()
    s.aim=-Math.PI+.08
    assert.deepEqual(view(),first)
    assert.equal(s.aim,-Math.PI+.08)
    s.orbit=.15
    assert.notDeepEqual(view(),first)
    s.orbit=0
    s.phase='strike'
    assert.deepEqual(view(),first)
    s.phase='aim'
    s.aim+=.32
    const turned=view()
    assert.notDeepEqual(turned,first)
    assert.equal(s.anchorYaw,s.aim)
    s.aim+=.02
    assert.deepEqual(view(),turned)
    resetLens(s)
    assert.notDeepEqual(view(),turned)
    s.lockAim=false
    s.aim-=.02
    assert.deepEqual(view(),turned)
  })
  test(name+' camera clears rails and keeps cue off the controls on every heading',()=>{
    const g=new Game(sn), {w,l,r}=g.t
    const view={width:1920,height:1080}
    const s={phase:'aim',aim:0}
    const update=rig()
    resetLens(s)
    for(const zoom of [zoomLimits.near,1.22,zoomLimits.far])for(const pitch of [.084,.49,1.47])
      for(const [x,z] of [[0,0],[w-r,.3],[-w+r,-.24],[.26,l-r],[-.32,-l+r]]) {
        Object.assign(g.cue,{x,z})
        for(let j=0;j<360;j+=2) {
          Object.assign(s,{aim:j*Math.PI/180,zoom,pitch,snap:true})
          const c=update(g,s,.01,16/9)
          const [u,v,d]=project(c,view,x,z,r)
          assert(Math.abs(u-960)<.00001)
          assert(v<.73*view.height && v>.6*view.height && d>.3)
          assert(Math.abs(c.eye[0])<=3.080001 && c.eye[2]>-2.63001 && c.eye[2]<4.27001)
          const a=onTable(c,view,u,v,r)
          assert(Math.hypot(a.x-x,a.z-z)<1e-8)
        }
      }
  })
  test(name+' wheel travels smoothly without a wide lens or shrinking the cue too far',()=>{
    const g=new Game(sn), {w,l,r}=g.t
    const view={width:1280,height:720}
    const s={phase:'aim',aim:0}
    resetLens(s)
    const update=rig()
    const size=zoom=>{
      Object.assign(s,{zoom,snap:true})
      const c=update(g,s,0,16/9)
      assert(2*Math.atan(1/c.sy)<59*Math.PI/180)
      return r*c.sy*view.height/project(c,view,g.cue.x,g.cue.z,r)[2]
    }
    assert(size(zoomLimits.far)>(sn?18:28))
    for(const [x,z] of [[0,0],[w-r,.3],[-w+r,-.24],[.26,l-r],[-.32,-l+r]]){
      Object.assign(g.cue,{x,z})
      for(const pitch of [.084,.49,1.08,1.47])for(let j=0;j<360;j+=10){
        Object.assign(s,{pitch,aim:j*Math.PI/180})
        let last=Infinity
        for(const zoom of [zoomLimits.near,.4,.72,1.22,1.35,zoomLimits.far]){
          const d=size(zoom)
          assert(d<last)
          last=d
        }
        assert(last>=.82*size(1.22))
        assert.equal(size(2.08),last) // a legacy saved zoom must also obey the limit
      }
    }
    zoomMap(s,g.t,.01,.2,.3,16/9)
    assert(s.mapZoom>=.84 && s.mapZoom<1)
    assert(s.mapX===0 && s.mapZ===0)
  })
  test(name+' widest spectator shot fits the pockets even from the bar',()=>{
    const g=new Game(sn),view={width:1280,height:720}
    const s={phase:'roll',aim:0}
    resetLens(s)
    s.overviewZoom=zoomLimits.overview
    for(const watchPitch of [.31,.48,.78,.95,1.08,1.47])for(let j=0;j<360;j+=4){
      Object.assign(s,{watchPitch,watchYaw:j*Math.PI/180})
      const c=rig()(g,s,0,16/9)
      assert(2*Math.atan(1/c.sy)<66*Math.PI/180)
      for(const p of g.t.pockets){
        const [x,y]=project(c,view,p.x,p.z)
        assert(x>0 && x<view.width && y>0 && y<view.height)
      }
    }
  })
  test(name+' resting camera reaches an exactly reusable view after a transition',()=>{
    const g=new Game(sn),s={phase:'aim',aim:3.1}
    resetLens(s)
    const update=rig()
    update(g,s,0,16/9)
    Object.assign(s,{phase:'roll',watchYaw:-3.1})
    for(let i=0;i<150;i++)update(g,s,1/60,16/9)
    const resting=update(g,s,1/60,16/9)
    assert.deepEqual(resting,rig()(g,s,0,16/9))
    s.watchYaw+=.00003
    assert.notDeepEqual(update(g,s,1/60,16/9),resting)
  })
  test(name+' exact picking follows the visible sphere in perspective and overhead',()=>{
    const g=new Game(sn), {r}=g.t
    const view={width:940,height:610}
    const s={phase:'aim',aim:0}
    resetLens(s)
    g.b.length=3
    Object.assign(g.cue,{x:0,z:.46})
    Object.assign(g.b[1],{x:.116,z:.023})
    Object.assign(g.b[2],{x:.21,z:-.25})
    for(const top of [false,true])for(const zoom of [.4,1.22,2]) {
      Object.assign(s,{top,zoom})
      const c=rig()(g,s,0,view.width/view.height)
      const camera=new Float32Array(20)
      writeCamera(camera,c)
      assert(camera.every(Number.isFinite))
      const xy=project(c,view,.116+.6*r,.023,r)
      assert.deepEqual(pick(c,view,g,...xy),{x:.116,z:.023})
      assert.equal(pick(c,view,g,...project(c,view,0,.46,r)),null)
    }
  })
  test(name+' spectator lens frames every pocket and follows the shortest yaw',()=>{
    const g=new Game(sn)
    const s={phase:'roll',aim:0}
    resetLens(s)
    for(const aspect of [1.25,1.5,16/9,21/9])for(let j=0;j<180;j+=4){
      const view={width:1080*aspect,height:1080}
      s.watchYaw=j*Math.PI/180
      const c=rig()(g,s,.01,aspect)
      for(const p of g.t.pockets){
        const [x,y]=project(c,view,p.x,p.z)
        assert(x>view.width*.04 && x<view.width*.96)
        assert(y>120 && y<1030)
      }
    }
    const update=rig()
    Object.assign(s,{phase:'aim',aim:Math.PI-.02})
    const a=update(g,s,0,1.7)
    s.aim=-Math.PI+.02
    const b=update(g,s,.03,1.7)
    assert(Math.hypot(...a.eye.map((v,i)=>v-b.eye[i]))<.1)
  })
}
