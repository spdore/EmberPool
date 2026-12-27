// Compare the rendered frames after a history of unrelated writes, not
// just the fresh snapshot. Page copies never run during the reference draw.
// For exact odd sizes at fractional system DPI pass --force-device-scale-factor=1.
const fs=require('node:fs')
const assert=require('node:assert/strict')
function check(){
  const {canvas,gl,frame}=inspectScene()
  const {width,height}=canvas
  if(frame.scale!==2 || !frame.hdr)throw Error('Expected an HDR 2x2 grid')
  const stats=frame.base.stats
  const a=new Uint8Array(4*width*height),b=new Uint8Array(a.length)
  const read=out=>gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,out)
  const report={width,height,internal:frame.pixels,rows:[]}
  for(const mode of ['eight','sn','skill']){
    debugGame().start(mode)
    if(debugGame().s.phase==='hand')document.querySelector('#ready').click()
    const {g,s,render}=debugGame()
    const yaw=s.aim
    const draw=()=>{
      s.snap=true
      if(!render(g,s,0))throw Error('Missing frame')
    }
    for(const key of ['turn','top','tip','powder','clear','spin','drop','roll','pulse','zoom']){
      if(key==='pulse' && mode!=='skill')continue
      Object.assign(s,{phase:'aim',time:20,aim:yaw,lockAim:true,anchorYaw:yaw,orbit:0,
        zoom:key==='tip'?.72:key==='zoom'?.31:1.22,pitch:key==='tip'?.105:.378,
        chalkAt:-10,top:key==='top'||key==='roll',mapZoom:1,skill:0,guide:true,paths:false})
      stats.enabled=true
      stats.peakPages=0
      stats.overflow=0
      const previous=stats.hits-stats.repeats
      const oldX=g.b[0].x
      draw()
      for(let j=0;j<17;j++){
        s.time+=.037
        s.aim=yaw+.21*Math.sin(.37*j)
        s.pull=.006*j
        if(j===4 && (key==='powder'||key==='clear'))s.chalkAt=s.time
        if(j===14 && key==='clear')s.time+=2
        if(key==='spin')g.b[1].view.q.set([0,Math.sin(.22*j),0,Math.cos(.22*j)])
        if(key==='drop'){
          g.b[1].off=true
          g.b[1].view.drop=j/16
        }
        if(key==='roll'){
          s.phase='roll'
          g.b[0].x=.38*Math.sin(.47*j)
        }
        if(key==='pulse')s.skill=1
        if(j===8 || j===12){draw();draw()} // cross repeated frames
        draw()
      }
      read(a)
      const hits=stats.hits-stats.repeats-previous
      stats.enabled=false
      draw()
      read(b)
      if(gl.getError() || gl.isContextLost())throw Error('Graphics context failed')
      let changed=0,max=0,first
      for(let i=0;i<a.length;i++)if(a[i]!==b[i]){
        changed++
        max=Math.max(max,Math.abs(a[i]-b[i]))
        first??={x:(i>>2)%width,y:height-1-Math.floor((i>>2)/width),actual:a[i],expected:b[i]}
      }
      report.rows.push({mode,key,hits,changed,max,first,peak:stats.peakPages,overflow:stats.overflow,bytes:stats.bytes})
      g.b[0].x=oldX
      g.b[1].off=false
      g.b[1].view.drop=0
    }
  }
  stats.enabled=true
  report.stats=stats
  return report
}
module.exports=async({win,w,wait})=>{
  const [width,height]=(process.env.PAGED_CHECK||'3840x2160').split('x').map(Number)
  const dpi=await w.executeJavaScript('devicePixelRatio')
  let x=Math.round(width/dpi),y=Math.round(height/dpi)
  for(let i=0;i<5;i++){
    win.setContentSize(x,y)
    await wait(300)
    const [dw,dh]=await w.executeJavaScript('[inspectScene().canvas.width,inspectScene().canvas.height]')
    if(dw===width&&dh===height)break
    x+=Math.sign(width-dw)
    y+=Math.sign(height-dh)
  }
  const data=await w.executeJavaScript('('+check.toString()+')()',true)
  fs.mkdirSync('work/reports',{recursive:true})
  fs.writeFileSync('work/reports/pages-'+width+'x'+height+'.json',JSON.stringify(data,null,2))
  const changed=data.rows.filter(r=>r.changed),hits=data.rows.reduce((n,r)=>n+r.hits,0)
  fs.appendFileSync('work/test.log',JSON.stringify({width,height,checks:data.rows.length,hits,bytes:data.stats.bytes,changed})+'\n')
  assert.deepEqual([data.width,data.height],[width,height])
  assert.deepEqual(changed,[])
  assert(data.stats.bytes>0 && data.stats.bytes<=108*1024*1024+width*height*4)
  assert(data.rows[0].bytes<=48*1024*1024+width*height*4)
  assert(data.stats.grows<=1)
  assert(data.rows.every(r=>r.hits>0||r.key==='zoom'))
}
