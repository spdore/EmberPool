// Check real readbacks from the full renderer against the retained paths.
// A second executable can be an independently built reference revision.
const assert = require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs')
const path=require('node:path')
const env=process.env
const names=['steady','aim','orbit','low','map','roll','skill','pull','menu','curve','chalk','place']
const ui=['title','skill','armed','map','pause','end','guide','small']
const scenes=env.GAME_ACTIONS?env.GAME_ACTIONS.split(','):names
const sizes=(env.BENCH_RES||'2560x1440,1919x1079').split(',')
const modes=(env.GAME_MODES||'eight,sn,ui').split(',')
const [candidate='work/bin/Ember.exe',source=candidate]=process.argv.slice(2)
const same=path.resolve(source)===path.resolve(candidate)
const report={source:path.basename(source),candidate:path.basename(candidate),samples:[]}
assert(sizes.every(s=>/^\d+x\d+$/.test(s)))
assert(scenes.every(s=>names.includes(s)))
assert(modes.every(s=>['eight','sn','ui'].includes(s)))
fs.mkdirSync('work/reports',{recursive:true})
fs.mkdirSync('work/native',{recursive:true})
let changed=0,pixels=0,max=0
for(const size of sizes)for(const mode of modes){
  if(!same && mode==='ui' && !env.GAME_MODES)continue
  const list=mode==='ui'?ui:scenes.filter(s=>mode!=='sn'||!['skill','menu'].includes(s))
  if(!list.length)continue
  const args=['--test','--size='+size,'--scenes='+list.join(',')]
  if(mode==='sn')args.push('--sn')
  if(mode==='ui')args.push('--input-test')
  if(env.BENCH_HUD==='1')args.push('--hud')
  const frames=list.map(scene=>'work/native/'+(mode==='ui'?'ui-':mode==='sn'?'sn-':'')+scene+'.bmp')
  const run=(binary,extra)=>{
    const t=Date.now()
    execFileSync(path.resolve(binary),[...args,...extra],{windowsHide:true,timeout:90000})
    const log=fs.readFileSync('work/reports/native.log','utf8')
    const dims=log.match(/Output (\d+) x (\d+), internal (\d+) x (\d+) x(\d+), HDR format (\d+) \+ D32F/)
    assert(dims)
    const [w,h]=size.split('x').map(Number)
    assert.deepEqual(dims.slice(1).map(Number),[w,h,w*2,h*2,1,10])
    if(mode==='ui')assert.match(log,/Input tests passed:/)
    for(const file of frames)assert(fs.statSync(file).mtimeMs>=t-50,'Stale frame: '+file)
  }
  run(source,same?['--full-resolve','--uncached','--all']:[])
  const originals=frames.map(f=>fs.readFileSync(f))
  run(candidate,env.TEST_SSE2==='1'?['--sse2']:[])
  for(let i=0;i<list.length;i++){
    const a=originals[i],b=fs.readFileSync(frames[i])
    assert(a.subarray(0,54).equals(b.subarray(0,54)))
    assert.equal(a.length,b.length)
    const count=(a.length-54)/4
    let diff=0,peak=0
    if(!a.equals(b)){
      for(let k=54;k<a.length;k+=4){
        const delta=Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]))
        if(delta>0)diff++
        peak=Math.max(peak,delta)
      }
    }
    pixels+=count
    changed+=diff
    max=Math.max(peak,max)
    if(diff)console.log(mode,size,list[i],diff,'changed pixels, max',peak)
    report.samples.push({mode,size,scene:list[i],pixels:count,changed:diff,max:peak})
  }
  console.log(mode,size,list.length,'checked')
}
Object.assign(report,{pixels,changed,max})
console.log(report.samples.length,'frames,',pixels,'pixels,',changed,'changed, max RGB delta',max)
fs.writeFileSync('work/reports/native-verify.json',JSON.stringify(report,null,2))
assert(report.samples.length)
assert.equal(changed,0,'Full-resolution scene must be preserved')
