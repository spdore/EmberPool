const fs = require('fs')
module.exports = (win, app) => {
  const w = win.webContents
  let failed = false
  if (process.env.HD_REVIEW) win.setContentSize(2560, 1346)
  w.on('console-message', (e) => {
    fs.appendFileSync('work/test.log', String(e.message) + '\n')
    if (e.level === 'error' || /shader error|warning X[0-9]+/i.test(e.message)) failed = true
  })
  w.on('did-finish-load', async () => {
    // Electron persists per-origin zoom between runs in the test profile.
    w.setZoomFactor(1)
    let wait = (ms) => new Promise((r) => setTimeout(r, ms))
    let shot = async (name, cmd = '') => {
      if (cmd) await w.executeJavaScript(cmd, true)
      await w
        .executeJavaScript(
          'new Promise(resolve=>{let start=performance.now();let i=0;function check(){if(++i>=10||performance.now()-start>2300)resolve([i,performance.now()-start]);else requestAnimationFrame(check)}requestAnimationFrame(check)})',
        )
        .then((v) => fs.appendFileSync('work/test.log', name + JSON.stringify(v) + '\n'))
      await wait(260)
      let pic = await w.capturePage()
      fs.writeFileSync('work/' + name + '.png', pic.toPNG())
      fs.writeFileSync('work/' + name + 's.jpg', pic.resize({ width: 960 }).toJPEG(88))
    }
    try {
      for (
        let k = 0;
        k < 215 && !(await w.executeJavaScript("document.querySelector('#loading').hidden"));
        k++
      )
        await wait(200)
      fs.appendFileSync(
        'work/test.log',
        '\n' + JSON.stringify((await app.getGPUInfo('complete')).auxAttributes.glRenderer),
      )
      if (!(await w.executeJavaScript("document.querySelector('#loading').hidden")))
        throw Error('Load timeout')
      if (process.env.FRAME_BENCH) return await require('./benchmark.cjs')({ win, w, wait })
      if (process.env.CLARITY_CHECK)
        return await require('./verify-clarity.cjs')({ win, w, wait, shot })
      if (process.env.VIEW_CHECK) return await require('./verify-views.cjs')({ win, w, wait, shot })
      if (process.env.DETAIL_CHECK) return await require('./verify-detail.cjs')({ win,w,shot,wait })
      if (process.env.RETAIN_CHECK) return await require('./verify-retained.cjs')({ win,w,shot,wait })
      if (process.env.PAGED_CHECK) return await require('./verify-pages.cjs')({ win,w,wait })
      if (process.env.NATIVE_ART) {
        fs.mkdirSync('work/native/art',{recursive:true})
        const icons=await w.executeJavaScript('('+require('./controls.cjs').toString()+')()')
        fs.writeFileSync('work/native/art/controls.png',Buffer.from(icons.split(',')[1],'base64'))
        if(process.env.NATIVE_ART==='controls')return
        for (const name of ['labels','artwork','numbers','scratches']) {
          const png=await w.executeJavaScript('paintMaterial('+JSON.stringify(name)+')')
          fs.writeFileSync('work/native/art/'+name+'.png',Buffer.from(png.split(',')[1],'base64'))
        }
        return
      }
      await shot('home')
      await shot('pool', "document.querySelector('#eight').click()")
      const aiming = await w.executeJavaScript(`(()=>{
 const canvas=document.querySelector('canvas')

 let result=[]
 for(const top of [false,true]){
  if(top)document.querySelector('#cam').click()
  const move=(delta)=>{
    const ev=(type,x)=>new PointerEvent(type,{pointerId:1,clientX:x,clientY:347,bubbles:true})
    const capture=canvas.setPointerCapture;canvas.setPointerCapture=()=>{}
    const start=window.readAim()[0]
    canvas.dispatchEvent(ev('pointerdown',650))
    // A true zero-motion click now aims. A one-pixel return must stay a drag.
    if(delta===0)canvas.dispatchEvent(ev('pointermove',651))
    canvas.dispatchEvent(ev('pointermove',650+delta))
    canvas.dispatchEvent(ev('pointerup',650+delta))
    canvas.setPointerCapture=capture
    return (window.readAim()[0]-start)*180/Math.PI
  }
  document.querySelector('#coarse').click()
  if(!top){result.push(move(100));move(-100)}
  const before=window.readAim()[0]
  document.querySelector('#fine').click()
  result.push(window.readAim()[0]-before,move(100),move(-100),move(0))
  document.querySelector('#coarse').click()
  if(top)document.querySelector('#cam').click()
 }
 return result
 })()`)
      fs.writeFileSync('work/precision.json', JSON.stringify(aiming))
      const expected = [12, 0, 0.2, -0.2, 0, 0, 0.2, -0.2, 0]
      if (aiming.some((v, i) => Math.abs(v - expected[i]) > 1e-9))
        throw new Error('precision failure')
      await shot('frozen', 'pose(5)')
      await shot('rail', 'pose(0)')
      await shot('close', 'pose(1)')
      await shot('masse', 'pose(2)')
      await shot('wall', 'pose(3)')
      await shot('wood', 'pose(4)')
      await shot('rub', "document.querySelector('#chalk').click()")
      await shot('top', "document.querySelector('#cam').click()")
      await shot('repro', "document.querySelector('#cam').click();pose(6)")
      await shot('sn', "document.querySelector('#snooker').click();document.querySelector('#ready').click()")
      await shot('break', "document.querySelector('#fire').click()")
      await shot(
        'low',
        "document.querySelector('#gear').click();document.querySelector('details').open=true",
      )
    } catch (err) {
      failed = true
      fs.appendFileSync('work/test.log', String(err.stack || err) + '\n')
    } finally {
      app.exit(failed ? 1 : 0)
    }
  })
}
