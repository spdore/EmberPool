const fs = require('node:fs')
const assert = require('node:assert/strict')

// This function is injected into the private offscreen build only.
function examine() {
  const ok = (condition, message) => {
    if (!condition) throw Error(message)
  }
  const report = { screen: [innerWidth, innerHeight], dpi: devicePixelRatio, tables: [] }
  const { tex, room, gl, canvas, frame, gpu } = inspectScene()
  const bounds=canvas.getBoundingClientRect()
  report.css=[bounds.width,bounds.height]
  report.output=[canvas.width,canvas.height]
  report.anisotropy=tex.aniso
  report.scale=frame.scale
  ok(canvas.width===Math.round(bounds.width*devicePixelRatio) &&
      canvas.height===Math.round(bounds.height*devicePixelRatio),'Physical pixels')
  ok(gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER,gl.HIGH_FLOAT).precision>=23,'Precision')
  ok(frame.hdr,'HDR framebuffer unavailable')
  ok(tex.maps.labels && tex.maps.timber.width===2048 && tex.maps.digits.width>=1536,'Materials')
  const ext=gl.getExtension('EXT_texture_filter_anisotropic')
  ok(tex.aniso===(ext?gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT):1),'Filtering')
  ok(room.cellar.instances===149,'Bottle batch')
  report.bottleLabels=room.cellar.instances
  // Each channel is now an independent R8 slice. Check the last level
  // as well as the original size to catch incomplete array mip chains.
  const grain=tex.maps.fibre
  ok(grain.width===2048 && grain.height===2048 && grain.bytes<=16*1024*1024,'Grain storage')
  {
    const before=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),fb=gl.createFramebuffer()
    const sample=new Uint8Array(4)
    report.grain=[]
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb)
    try{
      for(let slice=0;slice<3;slice++){
        gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,grain.texture,11,slice)
        ok(gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE,'Grain target '+slice)
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,sample)
        ok(gl.getError()===gl.NO_ERROR && sample[0]>100 && sample[0]<240,'Grain mip '+slice)
        report.grain.push(sample[0])
      }
      const [linen,plaster,ash]=report.grain
      ok(plaster<linen && linen<ash,'Grain channels')
    }finally{
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,before)
      gl.deleteFramebuffer(fb)
    }
  }
  // A single invalid reflection texel can reach every distant object
  // through mip generation. Check all six final mip levels before play.
  if(gl.getExtension('EXT_color_buffer_float')){
    const read=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)
    const probe=gl.createFramebuffer(),pixel=new Float32Array(4)
    const {texture,width}=tex.maps.studio
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,probe)
    try{
      for(let i=0;i<6;i++){
        gl.framebufferTexture2D(gl.READ_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,texture,Math.log2(width))
        gl.readPixels(0,0,1,1,gl.RGBA,gl.FLOAT,pixel)
        ok(!gl.getError() && pixel.every(Number.isFinite),'Invalid reflection face '+i)
      }
    }finally{
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,read)
      gl.deleteFramebuffer(probe)
    }
  }
  const rgb=new Uint8Array(4)
  const get=(x,z)=>{
    const [a,b]=project(x,z)
    gl.readPixels(Math.floor(a*devicePixelRatio),canvas.height-1-Math.floor(b*devicePixelRatio),1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgb)
    return Array.from(rgb).slice(0,3)
  }
  for(const mode of ['eight','sn']){
    debugGame().start(mode)
    if(debugGame().s.phase==='hand')document.querySelector('#ready').click()
    const {s,g,render,zoomLimits}=debugGame()
    const table={mode,frames:[],holes:[]}
    report.tables.push(table)
    const { deck }=inspectScene()
    ok(['bed','rails','frame'].every(k=>deck[k].instances===4),'Symmetry')
    for(const pose of [
      {zoom:1.22,pitch:.39},{zoom:zoomLimits.near,pitch:.12},{zoom:zoomLimits.far,pitch:1.41},{zoom:.5,pitch:.54,orbit:2.64},
      {phase:'roll',overviewZoom:zoomLimits.overview},{overviewZoom:3.2},{phase:'aim',top:true,mapZoom:4.7},{mapZoom:1}
    ]) {
      Object.assign(s,pose,{snap:true})
      render(g,s,0)
      const [w,h]=frame.pixels
      ok(w===canvas.width*frame.scale && h===canvas.height*frame.scale,'Internal resolution')
      table.frames.push({top:s.top,w,h,triangles:gpu.stats.triangles,calls:gpu.stats.calls})
      ok(gl.getError()===gl.NO_ERROR && !gl.isContextLost(),'WebGL error on '+JSON.stringify(pose))
    }
    const cloth=get(.19,-.14)
    ok(cloth[1]>55 && cloth[1]>cloth[0]*1.3,mode+' cloth '+cloth)
    for(const p of g.t.pockets){
      const sample=get(p.x,p.z)
      ok(sample[1]<cloth[1]*.75,mode+' obstructed pocket '+JSON.stringify({p,sample,cloth}))
      table.holes.push(sample)
    }
    ok(gl.getError()===gl.NO_ERROR && !gl.isContextLost(),'Graphics error')
  }
  debugGame().start('eight')
  return report
}

module.exports = async ({ win, w, wait, shot }) => {
  const reports = []
  if (process.env.REVIEW_DPI) {
    w.setZoomFactor(Number(process.env.REVIEW_DPI))
    await wait(500)
  }
  const dpi = await w.executeJavaScript('devicePixelRatio')
  if (process.env.REVIEW_DPI) assert.ok(Math.abs(dpi - Number(process.env.REVIEW_DPI)) < 0.001)
  for (const [width, height] of [
    [1440, 900],
    [2560, 1346],
    [2560, 1440],
    [3840, 2160],
  ]) {
    const zoom = w.getZoomFactor()
    const x = Math.round((width * zoom) / dpi),
      y = Math.round((height * zoom) / dpi)
    win.setContentSize(x, y)
    await wait(360)
    // Frameless and framed Electron windows can differ by one client pixel.
    let wx = x,
      wy = y
    for (let attempt = 0; attempt < 4; attempt++) {
      const [vw, vh] = await w.executeJavaScript(
        '[document.querySelector("canvas").width,document.querySelector("canvas").height]',
      )
      const dx = width - vw,
        dy = height - vh
      if (!dx && !dy) break
      wx += Math.sign(dx)
      wy += Math.sign(dy)
      win.setContentSize(wx, wy)
      await wait(250)
    }
    const result = await w.executeJavaScript('(' + examine.toString() + ')()', true)
    reports.push(result)
    fs.writeFileSync(
      dpi === 1 ? 'work/quality.json' : 'work/quality-dpi.json',
      JSON.stringify(reports, null, 2),
    )
    fs.appendFileSync(
      'work/test.log',
      '\n' +
        JSON.stringify({
          output: result.output,
          internal: result.tables[0].frames[0],
          scalefactor: result.dpi,
          textureFilter: result.anisotropy,
          frames: result.tables.reduce((a, t) => a + t.frames.length, 0),
          holes: result.tables.reduce((a, t) => a + t.holes.length, 0),
        }) +
        '\n',
    )
    assert.equal(result.scale, 2)
    if (width === 2560 && height === 1440 && dpi === 1) {
      await shot('farTable', 'Object.assign(debugGame().s,{pitch:.49,zoom:debugGame().zoomLimits.far,orbit:0,snap:true})')
      await shot(
        'nearTable',
        'Object.assign(debugGame().s,{pitch:.49,zoom:debugGame().zoomLimits.near,orbit:0,snap:true})',
      )
    }
    assert.deepEqual(result.output, [width, height])
    if (width === 3840 && dpi === 1) {
      await shot('ultra')
      await shot(
        'ultraMap',
        "document.querySelector('#cam').click();Object.assign(debugGame().s,{mapZoom:4.7,mapZ:-.72})",
      )
      await shot('ultraSn', "debugGame().start('sn');document.querySelector('#ready').click()")
      await shot('ultraSnTop', "document.querySelector('#cam').click()")
      await shot(
        'ultraBar',
        "debugGame().start('sn');document.querySelector('#ready').click();Object.assign(debugGame().s,{pitch:.138,zoom:.58,orbit:.27,snap:true})",
      )
      await shot('ultraHome', "debugGame().start('menu')")
    }
  }
}
