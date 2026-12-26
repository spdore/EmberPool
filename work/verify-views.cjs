const fs = require('node:fs')
// Compare the rendered disc with and without the cue. The first version
// only checked the CPU rejection list, so it could miss a shader regression.
function checkVisibility() {
  const {gl,canvas,viewport}=inspectScene()
  const stats={poses:0,samples:0,maxError:0}
  for(const mode of ['eight','sn']){
    debugGame().start(mode)
    if(debugGame().s.phase==='hand')document.querySelector('#ready').click()
    const {g,s,render,zoomLimits}=debugGame()
    const r=g.t.r
    for(let i=0;i<54;i++){
      g.cue.z=i%2?g.t.l-r:g.cue.sz
      g.cue.x=i%2?-.42:g.cue.sx
      Object.assign(s,{snap:true,pitch:[.084,.158,.49][i%3],
        orbit:[0,.06,-.12,.52,-1.45,.9][i%6],
        zoom:[zoomLimits.near,.49,1.22,zoomLimits.far][i%4],aim:i%2?.226:Math.sin(i*.25)*.21,
        top:i%7===4,elev:i%5===1?.94:0,side:i%5===1?.65:0,waiting:false})
      render(g,s,0)
      const [x,y,d]=project(g.cue.x,g.cue.z,r)
      const c=inspectScene().active
      const u=Math.floor(x*canvas.width/viewport.width),v=Math.floor((1-y/viewport.height)*canvas.height)
      const radius=Math.max(1,Math.floor(r*c.sy*canvas.height*.26/(c.ortho?1:d)))
      const w=2*radius+1
      const sample=()=>{
        const pixels=new Uint8Array(w*w*4)
        gl.readPixels(u-radius,v-radius,w,w,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
        return pixels
      }
      const a=sample()
      s.waiting=true
      render(g,s,0)
      const b=sample()
      for(let k=0;k<a.length;k+=4){
        if(a[k]<80 || a[k+1]<80)throw Error('Cue ball hidden '+mode+' '+i+' '+a.slice(k,k+3))
        stats.maxError=Math.max(stats.maxError,Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]))
      }
      stats.samples+=w*w
      stats.poses++
    }
  }
  if(stats.maxError>5)throw Error('Shaft covers ball '+JSON.stringify(stats))
  return stats
}
module.exports=async({w,shot})=>{
  const report = await w.executeJavaScript(
    `(()=>{
 const out=[]
 const canvas=document.querySelector('canvas')
 const restore=canvas.setPointerCapture; canvas.setPointerCapture=()=>{}
 const pointer=(type,xy,button=0)=> canvas.dispatchEvent(new PointerEvent('pointer'+type,{pointerId:10,clientX:xy[0],clientY:xy[1],button,bubbles:true}))
 function click(xy){pointer('down',xy); pointer('up',xy)}
 function drag(a,b,button){pointer('down',a,button);pointer('move',b,button);pointer('up',b,button)}
 function check(ok,txt) { if(!ok) throw Error(txt);out.push(txt) }
 try{
 for(const game of ['eight','sn']){
  debugGame().start(game)
  if(debugGame().s.phase==='hand')document.querySelector('#ready').click()
  let {s,g,render}=debugGame()
  const r=g.t.r
  function show(){s.snap=true;render(g,s,0)}
  const cam=()=>document.querySelector('#cam').click()
  function wheel(p,delta){canvas.dispatchEvent(new WheelEvent('wheel',{clientX:p[0],clientY:p[1],deltaY:delta,cancelable:true}))}
  const width=()=>Math.abs(project(g.cue.x+r,g.cue.z,r)[0]-project(g.cue.x-r,g.cue.z,r)[0])+Math.abs(project(g.cue.x,g.cue.z+r,r)[0]-project(g.cue.x,g.cue.z-r,r)[0])
  const b=g.b[1];for(const obj of g.b)obj.off=(obj!==g.cue&&obj!==b)
  Object.assign(g.cue,{x:0,z:.59});Object.assign(b,{x:.178,z:-.196})
  s.aim=0;show()
  for(const top of [false,true]){
   if(top){cam();show()}
   const note=game+' '+(top?'top':'aim')+' '
   let xy=project(b.x+.65*r,b.z,r)
   click(xy)
   check(Math.abs(s.aim-Math.atan2(b.x,.59-b.z))<1e-9,note+'ball edge to centre')
   show()
   click(project(-.19,.04))
   check(Math.abs(s.aim-Math.atan2(-.19,.55))<1e-7,note+'cloth')
   show()
   let a=s.aim
   click(project(g.cue.x,g.cue.z,r));click([12,200])
   check(s.aim===a,note+'ignore white and room')
   document.querySelector('#fine').click()
   drag([624,356],[625,356],0)
   check(Math.abs((s.aim-a)*180/Math.PI-.002)<1e-8,note+'one pixel fine')
   click(project(b.x,b.z,r))
   check(Math.abs(s.aim-Math.atan2(b.x,.59-b.z))<1e-9,note+'one tap in fine')
   document.querySelector('#coarse').click()
   show()
   a=s.aim
   let size=width(),anchor=project(-.19,.04).slice(0,2).map(Math.round), pin=inspectScene().world(...anchor)
   wheel(anchor,-480);show()
   check(width()>size*1.55,note+'zoom in')
   if(top){
    const moved=project(pin.x,pin.z)
    check(Math.hypot(moved[0]-anchor[0],moved[1]-anchor[1])<.0001,note+'zoom at pointer '+JSON.stringify([anchor,moved]))
    drag([500,400],[570,435],2);show()
    const after=project(pin.x,pin.z)
    check(Math.hypot(after[0]-anchor[0]-70,after[1]-anchor[1]-35)<.0001,note+'pan')
    click(project(-.19,.04))
    check(Math.abs(s.aim-Math.atan2(-.19,.55))<1e-7,note+'pan pick')
    s.aim=a
   }
   wheel(anchor,800);show()
   check(width()>=size*.82 && width()<size*.85 && a===s.aim,note+'zoom out without rotating')
   const remembered=[s.mapZoom,s.zoom]
   cam();show();cam();show()
   check(s.mapZoom===remembered[0]&&s.zoom===remembered[1],note+'independent lenses')
   window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyR'}));show()
   check(s.zoom===1.22&&s.mapZoom===1&&!s.mapX&&!s.mapZ&&s.aim===a,note+'reset')
  }
  cam()
  Object.assign(g.cue,{z:g.t.l-r});s.pitch=.086;s.aim=0;show()
  let last=width()
  for(let i=0;i<9;i++){wheel([670,435],-110);show();let v=width();let xy=project(g.cue.x,g.cue.z,r)
   check(v>last*1.04&&xy[1]<innerHeight*.78&&xy[1]>0,game+' rail zoom '+i)
   last=v
  }
 }
 }catch(e){out.push('FAIL '+e.message)}
 finally{canvas.setPointerCapture=restore}
 return out
 })()`,
    true,
  )
  fs.writeFileSync('work/views.json', JSON.stringify(report, null, 2))
  fs.appendFileSync(
    'work/test.log',
    '\n' + report.length + ' checks, last: ' + report.at(-1) + '\n',
  )
  if (report.some((entry) => entry.startsWith('FAIL ')) || report.length !== 60)
    throw Error('View tests failed: ' + report.at(-1))
  await shot('zoomRail')
  await shot(
    'zoomMap',
    "document.querySelector('#cam').click();Object.assign(debugGame().s,{mapZoom:2.6, mapZ:1.01})",
  )
  const visibility = await w.executeJavaScript('(' + checkVisibility.toString() + ')()', true)
  fs.appendFileSync('work/test.log', '\n' + JSON.stringify(visibility) + '\n')
  fs.writeFileSync('work/visibility.json', JSON.stringify(visibility, null, 2))
}
