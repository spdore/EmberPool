// Read back the entire RGB buffer once per frame for both paths. On a
// mismatch, preserve the first suspect frame for an exact image comparison.
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs')
const path=require('node:path')
const env=process.env
const [candidate='work/bin/Ember.exe',source=candidate]=process.argv.slice(2)
const sizes=(env.BENCH_RES||'1197x723,2560x1440').split(',')
const modes=(env.GAME_MODES||'eight,sn').split(',')
const hud=env.BENCH_HUD!=='0',sse2=env.TEST_SSE2==='1'
const strokes=env.TEST_STROKES==='1'
const budget=env.TEST_CACHE_MIB
const paged=env.TEST_PAGED==='1'
if(budget!==undefined)assert(/^\d{1,5}$/.test(budget))
assert(sizes.every(s=>/^\d+x\d+$/.test(s)))
assert(modes.every(s=>s==='eight'||s==='sn'))
const result={source:path.basename(source),candidate:path.basename(candidate),hud,sse2,strokes,runs:[]}
if(budget!==undefined)result.cacheMiB=Number(budget)
fs.mkdirSync('work/reports',{recursive:true})
fs.mkdirSync('work/native',{recursive:true})
let bad=0,total=0
for(const size of sizes)for(const mode of modes){
  const [w,h]=size.split('x').map(Number)
  function capture(reference,frame){
    const args=['--test','--replay','--size='+size]
    if(strokes)args.push('--strokes')
    if(reference)args.push('--all','--uncached','--full-resolve')
    if(!reference && budget!==undefined)args.push('--cache-mib='+budget)
    if(!reference && paged)args.push('--paged')
    if(!reference&&sse2)args.push('--sse2')
    if(hud)args.push('--hud')
    if(mode==='sn')args.push('--sn')
    if(frame!==undefined)args.push('--at='+frame)
    execFileSync(path.resolve(reference?source:candidate),args,{windowsHide:true,timeout:180000})
    if(frame!==undefined){
      const file=reference?'replay-a.bmp':'replay-b.bmp'
      fs.copyFileSync('work/native/replay.bmp','work/native/'+file)
      return fs.readFileSync('work/native/'+file)
    }
    const log=fs.readFileSync('work/reports/native.log','utf8')
    assert(log.includes('Output '+w+' x '+h+', internal '+2*w+' x '+2*h+' x1, HDR format 10 + D32F'))
    assert.equal(log.includes('HUD atlas'),hud)
    const [,count,hits]=log.match(/Replay passed: (\d+) frames, (\d+) reused/)
    const hashes=[...log.matchAll(/^rgb (\d+) ([a-f0-9]{16}) ([a-f0-9]{16})$/gm)].map(([line,n],i)=>{
      assert.equal(i,Number(n))
      return line
    })
    assert.equal(hashes.length,Number(count))
    assert.ok(hashes.length>=200 && new Set(hashes.map(x=>x.slice(-33))).size>100)
    if(reference)assert.equal(Number(hits),0)
    const restored=strokes?Number(log.match(/Strokes: 4, restored from underlay: (\d+)/)?.[1]):0
    assert.ok(Number.isFinite(restored))
    const unavailable=log.includes('Snapshot unavailable')
    const atlas=log.match(/Page atlas (\d+) x (\d+), (\d+) tiles, (\d+) bytes/)
    let pages
    if(atlas){
      const usage=log.match(/Page usage: (\d+) peak, (\d+) overflows, (\d+) needed/)
      pages={bytes:+atlas[4],capacity:+atlas[3],peak:+usage[1],overflow:+usage[2],demand:+usage[3]}
      assert(pages.bytes===pages.capacity*64*64*12 && pages.peak<=pages.capacity)
      if(budget!==undefined)assert(pages.bytes<=Number(budget)*1048576)
    }
    if(!reference && w*h*48>Number(budget)*1048576)assert(unavailable || pages,'Ignoring the simulated cap')
    if(!reference && paged && budget===undefined)assert(pages,'Missing page cache')
    if(unavailable)assert.equal(Number(hits),0)
    if(strokes && !reference && !unavailable && !pages && w<=2560 && h<=1440)assert.ok(restored>0)
    let extraBytes=0
    if(strokes){
      const usage=[...log.matchAll(/Underlay view (\d+): (\d+) of (\d+) bytes, (\d+) regions, (\d+) extra bytes/g)]
      for(const [,view,needed,base,regions,extra] of usage){
        assert.ok(+extra<=3*1048576 && +extra%65536===0)
        if(+regions)assert.ok(+needed<=+base + +extra,'Incomplete underlay in view '+view)
        extraBytes=Math.max(extraBytes,+extra)
      }
      if(extraBytes && budget!==undefined)assert(w*h*48+extraBytes<=Number(budget)*1048576)
      if(reference || unavailable || (w<=2560 && h<=1440))assert.equal(extraBytes,0)
    }
    return {hashes,hits:Number(hits),restored,unavailable,extraBytes,pages}
  }
  const a=capture(true),b=capture(false)
  assert.equal(a.hashes.length,b.hashes.length)
  const errors=a.hashes.map((x,i)=>x===b.hashes[i]?-1:i).filter(x=>x!==-1)
  const run={size,mode,frames:a.hashes.length,reused:b.hits,restored:b.restored,errors}
  if(b.pages)run.pages=b.pages
  if(strokes)run.extraBytes=b.extraBytes
  if(b.unavailable)run.fallback=true
  else if(w*h*4<=36000000 && !b.pages?.overflow)assert(run.reused>100)
  if(errors.length&&!bad){
    const frame=errors[0],ref=capture(true,frame),output=capture(false,frame)
    let changes=0,max=0,x0=w,x1=-1,y0=h,y1=-1
    assert.equal(ref.length,output.length)
    for(let j=54;j<ref.length;j+=4){
      const d=Math.max(...[0,1,2].map(k=>Math.abs(ref[j+k]-output[j+k])))
      if(d){
        ++changes
        max=Math.max(max,d)
        const p=(j-54)/4,x=p%w,y=h-1-Math.floor(p/w)
        x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)
      }
    }
    run.first={frame,changes,max,x0,x1,y0,y1}
    console.log(run.first)
  }
  bad+=errors.length
  total+=a.hashes.length
  console.log(mode,size,run.frames,'frames,',run.reused,'reused,',errors.length,'mismatches',errors.slice(0,24).join(','))
  result.runs.push(run)
  fs.writeFileSync('work/reports/native-replay.json',JSON.stringify({...result,total,bad},null,2))
}
assert(total>0)
assert.equal(bad,0,'Inspect work/native/replay-{a,b}.bmp')
