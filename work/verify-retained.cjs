const fs=require('node:fs')
const assert=require('node:assert/strict')
function compare() {
  const {gl,canvas,frame}=inspectScene()
  const {width,height}=canvas
  const a=new Uint8Array(width*height*4), b=new Uint8Array(a.length)
  const grab=dest=>gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,dest)
  const report={width,height,frames:0,max:0,changed:0,different:0,first:null}
  const cache=frame.base.stats
  function compareFull(draw,mode,phase,i){
    grab(a)
    cache.enabled=false
    draw()
    grab(b)
    report.frames++
    for(let j=0;j<a.length;j++)if(a[j]!==b[j]){
      report.changed++
      const d=Math.abs(a[j]-b[j])
      report.max=Math.max(report.max,d)
      if(d>1){
        report.different++
        report.first??={mode,phase,i,x:(j>>2)%width,y:Math.floor((j>>2)/width),a:a[j],b:b[j]}
      }
    }
    if(gl.getError())throw Error('WebGL state')
  }
  for(const mode of ['eight','sn']){
    debugGame().start(mode)
    if(debugGame().s.phase==='hand')document.querySelector('#ready').click()
    const {g,s,render}=debugGame()
    const q=g.cue
    Object.assign(s,{top:true,guide:true})
    const draw=()=>{s.snap=true;render(g,s,0)}
    for(const phase of ['aim','hand','roll','wait','cpu','strike']){
      Object.assign(s,{phase,top:phase==='aim'||phase==='hand',time:20,watchYaw:.4,
        strokePose:{x:0,y:.028,z:.48,pitch:.32,dist:.7,tan:.4,yaw:.04,shift:0},holdView:phase==='roll'})
      if(phase==='hand')g.hand='D'
      for(let i=0;i<7;i++){
        cache.enabled=true
        draw()
        draw()
        draw()
        const hits=cache.hits
        if(phase!=='strike'){
          s.aim=Math.sin(i*5.7)*.61
          Object.assign(q,{x:.42*Math.sin(i*3),z:.61*Math.cos(1.4*i)})
          Object.assign(g.b[1],{x:.346*Math.sin(i*4),z:.78*Math.sin(i),off:i===4})
          g.b[1].view.drop=+(i===4)
        }
        s.pull=.05*i
        s.high=.6*Math.cos(i)
        s.elev=.5+.42*Math.sin(i)
        draw()
        if(cache.hits===hits && phase!=='strike')throw Error('Cache miss '+phase+' '+i)
        compareFull(draw,mode,phase,i)
      }
    }
  }
  // Vary the moving layers for many frames before comparing the output.
  // This exercises the actual history of the render targets, including
  // the first stroke after a saved rack and the depth clear during chalk.
  for(const mode of ['eight','sn']){
    debugGame().start(mode)
    if(debugGame().s.phase==='hand')document.querySelector('#ready').click()
    const {g,s,render}=debugGame()
    const draw=()=>{s.snap=true;render(g,s,0)}
    const yaw=s.aim
    for(const low of [false,true]){
      Object.assign(s,{phase:'aim',top:false,lockAim:true,aim:yaw,anchorYaw:yaw,orbit:0,
        pitch:low?.105:.378,zoom:low?.72:1.22,guide:true,time:20,chalkAt:-20})
      for(const [i,scenario] of ['turn','spin','chalk','wipe','drop','stroke','guide','move'].entries()){
        cache.enabled=true
        draw();draw();draw()
        if(!frame.base.bodies)throw Error('Missing saved spheres at '+scenario)
        for(let j=0;j<7;j++){
          s.time+=.031
          s.aim=yaw+.16*Math.sin(j*1.3+i*.6)
          s.pull=.017+.017*j
          s.high=.61*Math.sin(i+j)
          s.elev=j%2?.1:0
          if(scenario==='spin' && j===2)g.b[2].view.q.set([0,0,0,1])
          if(scenario==='chalk')s.chalkAt=s.time-.25
          if(scenario==='wipe' && j===3)s.time+=2
          if(scenario==='drop'){
            g.b[1].off=true
            g.b[1].view.drop=(j+1)/7
          }
          if(scenario==='guide')s.guide=j%2===1
          if(scenario==='stroke')s.phase='strike'
          if(scenario==='move')g.b.at(-1).x=.33*Math.sin(i+j)
          draw()
        }
        compareFull(draw,mode,(low?'low-':'locked-')+scenario,i)
        s.phase='aim'
        g.b[1].off=false
        g.b[1].view.drop=0
      }
    }
  }
  // Sparse motion amid a spread-out rack. The old neighbour may be off
  // screen, slotted last or at the far side of the table after a correction.
  for(const mode of ['eight','sn']){
    debugGame().start(mode)
    if(debugGame().s.phase==='hand')document.querySelector('#ready').click()
    const {g,s,render}=debugGame()
    Object.assign(s,{phase:'roll',top:true,guide:false,time:20,holdView:false,mapZoom:1})
    const draw=()=>{s.snap=true;render(g,s,0)}
    for(const [id,v] of g.b.entries()){
      v.x=(id%4-1.5)*.28
      v.z=(Math.floor(id/4)-2.5)*.38
      v.off=false;v.view.drop=0
    }
    for(let i=0;i<12;i++){
      cache.enabled=true
      draw();draw();draw()
      const hits=cache.hits
      const b=g.b[i%3===0?g.b.length-1:0]
      for(let j=0;j<8;j++){
        const n=i*8+j
        b.x=.415*Math.sin(n*.163)
        b.z=.87*Math.sin(n*.271)
        b.view.q.set([Math.sin(n*.21),0,0,Math.cos(n*.21)])
        b.off=i===6 && j>=3
        b.view.drop=b.off?(j-2)/5:0
        draw()
      }
      if(cache.hits-hits!==8)throw Error('Missing sparse updates')
      compareFull(draw,mode,'sparse',i)
    }
  }
  // The camera and balls stay fixed. Guide uploads, time-based overlays,
  // and their disappearance must each invalidate the previous image.
  debugGame().start('skill')
  if(debugGame().s.phase==='hand')document.querySelector('#ready').click()
  const {g,s,render}=debugGame()
  Object.assign(s,{top:true,guide:true,time:40})
  const draw=()=>{s.snap=true;render(g,s,0)}
  const changes=[{time:40.1},{guide:false},{guide:true},{skill:1},{time:40.4},
    {skill:0},{chalkAt:40.25},{time:40.9},{time:42},{mapZoom:1.2}]
  for(const [i,change] of changes.entries()){
    cache.enabled=true
    draw()
    draw()
    Object.assign(s,change)
    draw()
    if(frame.base.repeated!==(i===0))throw Error('Incorrect frame reuse at '+i)
    compareFull(draw,'skill','aim',i)
  }
  cache.enabled=true
  report.cache=cache
  return report
}
// Force an actual resource rebuild when the browser offers the test extension.
// Deleting a previous context's VAO can leave INVALID_OPERATION even when
// the restored scene looks correct.
async function restore() {
  const {gl,frame}=inspectScene()
  const ext=gl.getExtension('WEBGL_lose_context')
  if(!ext)return 'unsupported'
  const status=document.querySelector('#loading')
  const deadline=performance.now()+180000
  async function waitFor(ready){
    while(!ready()){
      if(performance.now()>deadline || status.textContent.includes('失败'))throw Error(status.textContent)
      await new Promise(resolve=>setTimeout(resolve,100))
    }
  }
  ext.loseContext()
  await waitFor(()=>gl.isContextLost() && !status.hidden)
  ext.restoreContext()
  await waitFor(()=>!gl.isContextLost() && status.hidden)
  const {g,s,render}=debugGame()
  if(inspectScene().frame===frame || !render(g,s,0) || gl.getError())throw Error('WebGL recovery')
  return 'ok'
}
module.exports=async({win,w,wait})=>{
  win.setContentSize(1000,640)
  await wait(300)
  const report=await w.executeJavaScript('('+compare.toString()+')()',true)
  report.restore=await w.executeJavaScript('('+restore.toString()+')()',true)
  fs.writeFileSync('work/reports/retained-check.json',JSON.stringify(report,null,2))
  fs.appendFileSync('work/test.log',JSON.stringify(report)+'\n')
  assert.equal(report.changed,0)
  assert(report.cache.restored>0 && report.cache.saved>=report.cache.restored)
}
