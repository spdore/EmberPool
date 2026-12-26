const fs=require('node:fs')
const assert=require('node:assert/strict')
// Camera-only views through the normal match shaders, without HUD chrome.
module.exports=async({win,w,shot,wait})=>{
  win.setContentSize(1600,960)
  await wait(340)
  const stats=await w.executeJavaScript(`(()=>{
    debugGame().start('eight')
    debugGame().panel.setAttribute('open','')
    for(const node of document.body.children)if(node.tagName!=='CANVAS')node.style.display='none'
    const {g,s,render}=debugGame(),{gl,frame,room}=inspectScene()
    const r=g.t.r
    Object.assign(s,{phase:'roll',holdView:true,snap:true})
    s.strokePose={x:0,y:r,z:-.69,yaw:0,pitch:.47,tan:.35,dist:.356,shift:0}
    const ns=[1,9,10,11,8,3,14,15,6,4]
    for(const b of g.b){
      const i=ns.indexOf(b.n)
      b.off=i<0
      b.view.drop=i<0?1:0
      if(i>=0){
        const j=i%5
        b.x=(j-2)*2.14*r+(i>=5?.98*r:0)
        b.z=-.69+(i<5?.8:-1.28)*r
      }
    }
    render(g,s,0)
    return {bottles:room.cellar.instances,bottleTriangles:room.cellar.num/3,
      internal:frame.pixels,glError:gl.getError(),frame:frame.scale}
  })()`)
  assert.equal(stats.glError,0)
  assert.equal(stats.bottles,149)
  assert.equal(stats.frame,2)
  await shot('detail-balls')
  const draw=';debugGame().render(debugGame().g,debugGame().s,0)'
  await shot('detail-spin',`for(const b of debugGame().g.b)b.visual({rx:.043,rz:.81,spin:.7},.03)`+draw)
  await shot('detail-bottles',`Object.assign(debugGame().s,{snap:true,strokePose:{x:-.65,y:1.017,z:-4.66,yaw:0,pitch:.059,tan:.243,dist:1.63,shift:0}})`+draw)
  fs.appendFileSync('work/test.log','\n'+JSON.stringify(stats)+'\n')
}
