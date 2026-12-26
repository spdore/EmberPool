import test from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../app/game.mjs'
import { resetLens } from '../app/aim.mjs'
import { onTable, pick, project, rig, writeCamera } from '../app/engine/camera.mjs'

for(const sn of [false,true]) {
  const name=sn?'snooker':'eight ball'
  test(name+' camera clears rails and keeps cue off the controls on every heading',()=>{
    const g=new Game(sn), {w,l,r}=g.t
    const view={width:1920,height:1080}
    const s={phase:'aim',aim:0}
    const update=rig()
    resetLens(s)
    for(const zoom of [.275,1.22,2.08])for(const pitch of [.084,.49,1.47])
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
