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
  assert.equal(report.different,0)
}
