import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameSize, filterTexture } from '../app/clarity.mjs'
import { chalkBounds } from '../app/chalk.mjs'
import { background, coverage } from '../app/engine/retained.mjs'
import { underlay } from '../app/engine/underlay.mjs'
import { pageLayout,pageSize } from '../app/engine/pages.mjs'
import { frameFloats } from '../app/engine/gpu.mjs'
import { projection, writeCamera } from '../app/engine/camera.mjs'
import { orbitBudget } from '../app/engine/orbit.mjs'

test('only sustained camera pressure selects temporal samples, recovery waits for rest',()=>{
  const choose=orbitBudget()
  for(let i=0;i<90;i++)assert.equal(choose(false,50),false)
  for(const ms of [120,16,17,16,17,50,16,16,16,16,16,16,16,16])assert.equal(choose(true,ms),false)
  assert.equal(choose(true,33),false)
  assert.equal(choose(true,33),true)
  for(let i=0;i<60;i++)assert.equal(choose(true,6),true)
  assert.equal(choose(false,6),false)
  assert.equal(choose(true,6),true)
  for(let i=0;i<30;i++)assert.equal(choose(false,6),false)
  assert.equal(choose(true,6),false)
})

test('alternating delayed callbacks activate the motion path without oscillating on 60 Hz',()=>{
  const choose=orbitBudget()
  for(let i=0;i<120;i++)assert.equal(choose(true,1000/60),false)
  for(const ms of [33,16,33,16,33])choose(true,ms)
  for(let i=0;i<120;i++)assert.equal(choose(true,1000/60),true)
  assert.equal(choose(false,50),false)
  assert.equal(choose(true,40),true)
})

test('shaft tiles enclose perpendicular contacts and both end caps at every elevation',()=>{
  const w=5120,h=2880,view=new Float32Array(frameFloats),area=coverage(w,h,64)
  const {PI,cos,sin,min,max,sqrt}=Math
  let checked=0
  for(let j=0;j<256;j++){
    const a=2*PI*j/127,yaw=.69*sin(j),pitch=.105+1.2*(j%13)/12
    const dir=[sin(yaw)*cos(pitch),-sin(pitch),-cos(yaw)*cos(pitch)]
    writeCamera(view,j%5===0?projection([0,2,0],[0,-1,0],[-1,0,0],1,w/h,true):
      projection(dir.map((x,i)=>-x*(.35+(j%7)*.22)+(i===1?.03:0)),dir,[0,1,0],.39,w/h,false,.12))
    const lift=1.53*(j%23)/22,dx=cos(a)*1.47*cos(lift),dz=sin(a)*1.47*cos(lift),dy=1.47*sin(lift)
    view.set([.64,1.27,.028,0,0,.03,0,1,dx,.03+dy,dz,1],20)
    area.start(view)
    const [l,b,width,height]=area.shade(),tiles=[]
    area.regions((...args)=>tiles.push(args))
    for(let k=0;k<97;k++){
      const t=k%5===0?0:k%5===1?1:k/97,y=.03+dy*t
      if(y*8>9.23)continue
      const r=(.008+.26*y)*sqrt(9.23-y*8)
      const theta=!t||t===1?k*PI/4:a+(k%2?1:-1)*PI/2
      const x=t*dx+r*cos(theta),z=t*dz+r*sin(theta)
      const s=max(0,min(1,(x*dx+z*dz)/(dx*dx+dz*dz))),q=.03+dy*s
      if(Math.abs(x)>.74||Math.abs(z)>1.37||8*q+((x-dx*s)**2+(z-dz*s)**2)/(.008+.26*q)**2>9.25)continue
      const space=i=>(x-view[0])*view[i]-view[1]*view[i+1]+(z-view[2])*view[i+2]
      const f=view[3]?1:space(12)
      if(f<.012)continue
      const px=.5*w*(1+view[16]*space(4)/f),py=.5*h*(1+view[11]+view[17]*space(8)/f)
      if(px<0||py<0||px>=w||py>=h)continue
      assert(l<=px && b<=py && px<l+width && py<b+height)
      assert(tiles.some(([x,y,r,t])=>x<=px && y<=py && px<r && py<t))
      checked++
    }
  }
  assert(checked>6500)
})

test('chalk depth contains the rotated tip, block and all visible dust throughout the slide',()=>{
  const {min,max,sin,cos}=Math
  const ease=x=>{x=min(1,max(0,x));return x*x*(3-2*x)}
  for(const [width,height,w,h] of [[2560,1440,5120,2880],[1197,723,2992,1808],[3440,1440,3440,1440],[800,900,1600,1800]]){
    const unit=min(width*.108,height*.18),u=unit*w/width,v=unit*h/height
    for(let j=0;j<=240;j++){
      const t=j/200,k=ease(t/.19)*(1-ease((t-.925)/.275))
      const [l,b,r,a]=chalkBounds(k,width,height,w,h)
      const angle=.49+.055*sin(t*4),c=cos(angle),s=sin(angle)
      function inside(x,y,margin=0){
        const px=.2*w+u*(c*x+s*y-2.5*(1-k))
        const py=.41*h+v*(c*y-s*x-1.85*(1-k))
        if(px+u*margin<0||py+v*margin<0||px-u*margin>=w||py-v*margin>=h)return
        assert(l<=max(0,px-u*margin)&&b<=max(0,py-v*margin))
        assert(r>=min(w,px+u*margin)&&a>=min(h,py+v*margin))
      }
      for(const x of [-.193,.193])for(const y of [-4,.002])inside(x,y)
      const f=t*21.991149
      inside(.109*sin(f),-.048+.044*sin(f)**2+.68*(1-k),.77)
      for(let i=0;i<96;i++){
        const p=t-.185-(i%32)*.022
        if(p<=0||p>=.39)continue
        const q=p*2.56
        inside(sin(i*51)*(.12+q*.55)-q*.24,.05-q*q*.85+q*sin(i*8)*.2,.01)
      }
    }
  }
  const mask=coverage(5120,2880,64)
  mask.box(...chalkBounds(1,2560,1440,5120,2880))
  let pixels=0
  mask.regions((x,y,r,t)=>pixels+=(r-x)*(t-y))
  assert(pixels>0 && pixels<5120*2880*.22)
})

test('partial resolve includes old and new tiles, then forgets the old footprint',()=>{
  const view=new Float32Array(40)
  writeCamera(view,projection([0,2,0],[0,-1,0],[0,0,-1],1,2,true))
  const area=coverage(384,192)
  area.start(view)
  area.effect([-1.5,.5,1,-1])
  assert.equal(area.pack(),1)
  assert.deepEqual([...area.spans.slice(0,4)],[-1,-1,-.5,0])
  area.start(view,true)
  area.effect([1.5,.5,1,-1])
  assert.equal(area.pack(true),2)
  assert.deepEqual([...area.spans.slice(0,8)],[-1,-1,-.5,0,.5,-1,1,0])
  area.start(view,true)
  assert.equal(area.pack(),0)
  assert.equal(area.pack(true),1)
  assert.deepEqual([...area.spans.slice(0,4)],[.5,-1,1,0])
  area.start(view,true)
  assert.equal(area.pack(true),0)
})

test('tile boundaries include adjacent filter taps and clip at the framebuffer edge',()=>{
  const view=new Float32Array(40)
  writeCamera(view,projection([0,2,0],[0,-1,0],[0,0,-1],1,2,true))
  const area=coverage(384,192)
  area.start(view)
  area.effect([.08,.5,1,-1])
  assert.equal(area.pack(),1)
  assert.deepEqual([...area.spans.slice(0,4)],[-.5,-1,.5,0])
  const odd=coverage(395,201)
  odd.all()
  assert.equal(odd.pack(),1)
  assert.deepEqual([...odd.spans.slice(0,4)],[-1,-1,1,1])
  const rectangles=[]
  odd.regions((...r)=>rectangles.push(r))
  assert.deepEqual(rectangles,[[0,0,395,201]])
})

test('sparse damage joins 32-bit runs and retains the partial last tile',()=>{
  const view=new Float32Array(frameFloats)
  const width=72*64+18,height=64*3
  writeCamera(view,projection([0,2,0],[0,-1,0],[0,0,-1],1,width/height,true))
  const area=coverage(width,height,64)
  function mark(first,last){
    for(let x=first;x<=last;x++){
      const center=Math.min(width-9,x*64+32)
      area.effect([(center-width/2)/96,0,1,-1])
    }
  }
  function row(merged){
    const out=[]
    area.regions((...args)=>out.push(args),merged)
    return out
  }
  area.start(view)
  mark(0,0);mark(31,32);mark(63,64);mark(72,72)
  assert.deepEqual(row(false),[[0,64,64,128],[1984,64,2112,128],[4032,64,4160,128],[4608,64,width,128]])
  area.start(view,true)
  mark(1,30);mark(33,62);mark(65,71)
  assert.deepEqual(row(true),[[0,64,width,128]])
  area.all()
  assert.deepEqual(row(false),[[0,0,width,height]])
})

test('non-adjacent columns merge up through successive rows and stop at gaps',()=>{
  const view=new Float32Array(frameFloats)
  writeCamera(view,projection([0,2,0],[0,-1,0],[0,0,-1],1,16,true))
  const area=coverage(4096,256,64)
  area.start(view)
  for(const x of [0,3,31,32,63])for(const y of [0,1,2,3]){
    if(x===3 && y===2)continue
    area.effect([x*.5-15.75,.75-.5*y,1,-1])
  }
  const list=[]
  area.regions((...r)=>list.push(r))
  assert.deepEqual(list,[[0,0,64,256],[192,0,256,128],[1984,0,2112,256],[4032,0,4096,256],[192,192,256,256]])
  assert.equal(area.pack(),5)
})

test('restoring one contact also repairs overlapping neighbours up to slot 21',()=>{
  const v=new Float32Array(frameFloats)
  writeCamera(v,projection([0,2,0],[0,-1,0],[0,0,-1],1,2,true))
  v[22]=.03
  v[25]=4
  v[32]=22
  const area=coverage(4096,2048,32)
  // Visit the far end first so a single forward sweep would miss it.
  for(const [id,x] of [[0,-.9],[2,.36],[8,.18],[21,0]])v.set([x,.03,0,.03],40+4*id)
  area.start(v)
  area.locate(v)
  assert.equal(area.balls(v,true),(1<<21)|(1<<8)|(1<<2)|1)
  area.effect([0,0,1,-1])
  assert.equal(area.balls(v,true),1)
  area.start(v,true)
  v[43]=0
  area.balls(v,false)
  const bounds=[]
  area.regions((...r)=>bounds.push(r))
  assert(bounds.some(([x,,u])=>x<1126 && u>1126),'dropped ball left a stale footprint')
})

test('one moving ball invalidates both sets of neighbours but leaves distant objects in place',()=>{
  const prior=new Float32Array(frameFloats)
  writeCamera(prior,projection([0,2,0],[0,-1,0],[0,0,-1],1,2,true))
  prior[22]=.03
  prior[25]=4
  prior[32]=22
  for(const [id,x] of [[0,-.62],[3,-.5],[5,.5],[8,-1.3],[21,1.4]])prior.set([x,.03,0,.03],40+4*id)
  const bit=id=>1<<id
  function verify(update,expected){
    const v=prior.slice(),area=coverage(4096,2048,32)
    area.start(prior)
    area.locate(prior)
    update(v)
    assert.equal(area.balls(v,false,prior),expected)
    const bounds=[]
    area.regions((...r)=>bounds.push(r))
    assert(bounds.length)
    if(expected&bit(21))assert(!bounds.some(([l,,r])=>l<=3481 && r>=3481))
  }
  verify(v=>{v[40]=.61},bit(8)|bit(21))
  verify(v=>{v[43]=0},bit(5)|bit(8)|bit(21))
  verify(v=>{v[40+3*4+88]=.4},bit(5)|bit(8)|bit(21))
  verify(v=>{v[40+21*4+176]=.1},bit(0)|bit(3)|bit(5)|bit(8))
  verify(v=>{v[36]=.123},0)
  verify(v=>{v[32]=16},0)
})

test('a hidden moving sphere can still affect lighting inside the frame',()=>{
  const view=new Float32Array(frameFloats)
  writeCamera(view,projection([0,2,0],[0,-1,0],[0,0,-1],1,1,true))
  view[22]=.03
  view[25]=4
  view[32]=3
  view.set([1.114,.03,0,.03, .987,.03,0,.03, -.83,.03,0,.03],40)
  const area=coverage(2048,2048,16)
  area.start(view)
  area.locate(view)
  assert.equal(area.balls(view,true),6)
  const next=view.slice()
  next[40]=1.4
  assert.equal(area.balls(next,false,view),4)
})

test('the rack atlas covers visible sphere silhouettes including shifted and clipped projections',()=>{
  const view=new Float32Array(frameFloats),w=2386,h=1446,size=512
  for(const ortho of [false,true]){
    writeCamera(view,projection([0,0,0],[0,0,-1],[0,1,0],.65,w/h,ortho,.15))
    view[32]=22
    for(let i=0;i<22;i++)view.set([i===0?-1.077:(i%6-2)*.066,i===1?.55:.055*(i%4),-1-i*.002,.029],40+i*4)
    const list=underlay(view,w,h,size)
    assert(list && list.length>1)
    for(const box of list){
      const {x,y,l,s,w:dx,h:dy}=box
      assert(x>=0 && y>=0 && dx>0 && dy>0 && x+dx<=size && y+dy<=size)
      assert(l>=0 && s>=0 && l+dx<=w && s+dy<=h)
      for(const q of list)if(box!==q)
        assert(x+dx<=q.x || x>=q.x+q.w || y+dy<=q.y || y>=q.y+q.h)
    }
    for(let i=40;i<128;i+=4)for(let j=0;j<480;j++){
      const t=j/240-1,r=view[i+3],radius=r*Math.sqrt(1-t*t)
      const scale=ortho?1:1/(-view[i+2]+r*t)
      const x=w*.5*(1+view[16]*scale*(view[i]+radius*Math.cos(j*2.4)))
      const y=h*.5*(1+view[11]+view[17]*scale*(view[i+1]+radius*Math.sin(j*2.4)))
      if(x>=0 && x<w && y>=0 && y<h)
        assert(list.some(q=>x>=q.l && x<q.l+q.w && y>=q.s && y<q.s+q.h))
    }
    assert.equal(underlay(view,w,h,8),null)
    view[32]=1
    view.set([0,0,-.03,.03],40)
    assert.equal(underlay(view,w,h,size),null)
    view.set([0,0,2,.03],40)
    assert.deepEqual(underlay(view,w,h,size),[])
  }
})

test('frame size uses physical pixels even above 200 percent DPI', () => {
  for (const dpi of [1, 1.25, 1.5, 2, 2.5, 3]) {
    const { w, h, samples } = frameSize(1536, 864, dpi, 16384)
    assert.equal(w, 1536 * dpi)
    assert.equal(h, 864 * dpi)
    assert.equal(samples, 2)
  }
})
test('4K coverage is four samples per output pixel', () => {
  const { w, h, samples } = frameSize(3840, 2160, 1, 8192)
  assert.deepEqual([w * samples, h * samples], [7680, 4320])
})
test('sparse 4K pages keep every sample, reuse slots and rebuild safely at capacity',()=>{
  const w=7678,h=4318,s=pageSize,nx=Math.ceil(w/s),ny=Math.ceil(h/s)
  const size=s*6,plan=pageLayout(w,h,size),mask=coverage(w,h,s)
  const cache=new Map()
  const view=new Float32Array(frameFloats)
  let seed=643
  function paint(x,y){mask.box(x*s+10,y*s+10,x*s+16,y*s+16)}
  function sample(allow=true){
    const need=new Set()
    mask.regions((x,y,r,t)=>{
      for(let v=y;v<t;v+=s)for(let u=x;u<r;u+=s)need.add(v*w+u)
    })
    assert.equal(plan.plan(mask),allow)
    if(!allow){
      assert.equal(plan.count,0)
      assert.equal(plan.loads,0)
      return
    }
    assert.equal(plan.count,need.size)
    for(let i=0;i<plan.loads*6;i+=6){
      const [x,y,r,t,a,b]=plan.copies.subarray(i,i+6)
      assert(x>=0 && r<=w && y>=0 && t<=h && a>=0 && b>=0 && a+r-x<=size && b+t-y<=size)
      for(let q=x;q<r;q+=s)cache.set(b*size+a+q-x,y*w+q)
    }
    for(let i=0;i<plan.count*6;i+=6){
      const [l,b,r,t,dx,dy]=plan.vertices.subarray(i,i+6)
      const x=Math.round((l+1)*w/2),y=Math.round((b+1)*h/2)
      assert(need.delete(y*w+x))
      assert.equal(Math.round((r+1)*w/2),Math.min(w,x+s))
      assert.equal(Math.round((t+1)*h/2),Math.min(h,y+s))
      assert.equal(cache.get((y+dy)*size+x+dx),y*w+x)
    }
    assert.equal(need.size,0)
  }
  mask.start(view)
  for(let i=0;i<6;i++)paint(i,0)
  sample()
  assert.equal(plan.loads,1)
  sample()
  assert.equal(plan.loads,0)
  mask.all()
  sample(false)
  for(let round=0;round<300;round++){
    mask.start(view)
    paint(nx-1,ny-1)
    for(let i=0;i<round%36;i++){
      seed=Math.imul(1664525,seed)+1013904223|0
      paint((seed>>>16)%nx,(seed&65535)%ny)
    }
    sample()
    sample()
    assert.equal(plan.loads,0)
    if(round%7===0){plan.forget();cache.clear()}
  }
})

test('4K static frames resolve the existing colour without a second framebuffer',()=>{
  const noop=()=>{}
  const passes=[]
  const cache=background({
    createVertexArray:noop,createBuffer:noop,bindVertexArray:noop,bindBuffer:noop,
    enableVertexAttribArray:noop,vertexAttribPointer:noop,vertexAttribDivisor:noop,
    bindFramebuffer:noop,useProgram:p=>passes.push(p),drawArrays:noop
  })
  const table={},view=new Float32Array(frameFloats)
  const draw=(moving=false,discard=false)=>{
    const reused=cache.begin(view,table,null,null,null,moving,false,false,discard)
    assert.equal(cache.tracked,null)
    assert.equal(reused,cache.repeated)
    cache.present('full','tiles',3840,2160)
    return reused
  }
  cache.resize(7680,4320,true)
  assert.equal(draw(),false)
  assert.equal(draw(),true)
  view[40]=.1 // white moves
  assert.equal(draw(),false)
  assert.equal(draw(),true)
  view[0]=1 // camera moves
  assert.equal(draw(),false)
  assert.equal(cache.cameraChanged,true)
  assert.equal(draw(false,true),false) // never present an incomplete supersampled surface
  assert.equal(cache.cameraChanged,false)
  assert.equal(draw(true),false)
  assert.equal(draw(),false) // first clean frame after an effect
  assert.equal(draw(),true)
  cache.resize(7680,4320,false)
  assert.equal(draw(),false)
  assert.deepEqual(passes,Array(10).fill('full'))
  assert.equal(cache.stats.bytes,0)
  assert.equal(cache.stats.captures,0)
})
test('4K reuses the small atlas, grows once and releases display and page resources on resize',()=>{
  for(const fail of ['none','atlas','display']){
    const active=new Set(),create=()=>{
      const id={}
      active.add(id)
      return id
    }
    const remove=id=>{if(id)assert.ok(active.delete(id))}
    let allocated=0
    const seen=[]
    const gl=new Proxy({
      canvas:{width:3840,height:2160},
      DEPTH_COMPONENT32F:1,FRAMEBUFFER_COMPLETE:2,
      createFramebuffer:create,createVertexArray:create,createBuffer:create,
      createTexture:()=>fail==='atlas' && ++allocated===3?null:create(),
      createRenderbuffer:()=>fail==='display'?null:create(),
      deleteTexture:remove,deleteVertexArray:remove,deleteBuffer:remove,
      deleteRenderbuffer:remove,deleteFramebuffer:remove,
      checkFramebufferStatus:()=>2,useProgram:p=>seen.push(p)
    },{get:(o,k)=>o[k]??(()=>{})})
    const cache=background(gl,'restore','color')
    const table={},view=new Float32Array(frameFloats)
    writeCamera(view,projection([0,2,0],[0,-1,0],[0,0,-1],1,2,true))
    view[25]=4
    const draw=(motion,paths=null)=>{
      const reused=cache.begin(view,table,null,null,paths,motion)
      if(!reused)cache.save(null)
      cache.present('full','partial',3840,2160)
      return reused
    }
    const small={pulse:[0,0,1,-1]},large={chalk:true}
    const display=fail==='display'?0:3840*2160*4
    cache.resize(7680,4320,true,1)
    const base=active.size
    assert.equal(draw(small),false)
    assert.equal(draw(small),false)
    assert.equal(cache.stats.bytes,48*1048576+display)
    assert.equal(draw(small),true)
    assert.equal(seen.at(-1),display?'partial':'full')
    assert.equal(draw(large),true)
    assert.equal(cache.stats.grows,1)
    if(fail==='atlas'){
      assert.equal(cache.stats.bytes,0)
      assert.equal(active.size,base)
      assert.equal(draw(small),false)
      assert.equal(seen.at(-1),'full')
    }else{
      assert.equal(cache.stats.bytes,108*1048576+display)
      assert.equal(draw(large),true)
      const paths={main:{instances:513,values:new Float32Array(4104)},top:{instances:0}}
      assert.equal(draw(small,paths),true)
      assert.equal(cache.stats.overflow,1)
      assert.equal(seen.at(-1),'full')
      assert.equal(draw(small),false)
      assert.equal(draw(small),true)
    }
    cache.resize(800,600,true,1)
    assert.equal(cache.stats.bytes,0)
    assert.equal(active.size,base)
  }
})
test('one output pixel per physical pixel at fractional Windows scaling', () => {
  const { w, h, samples } = frameSize(1706.671875, 897.328125, 1.5, 16384)
  assert.deepEqual([w, h, w * samples, h * samples], [2560, 1346, 5120, 2692])
})
test('an oversized drawing target falls back to native pixels on either axis', () => {
  for (const [w, h] of [
    [4097, 2160],
    [1500, 5096],
  ]) {
    assert.deepEqual(frameSize(w, h, 1, 8192), { w, h, samples: 1 })
  }
})
test('trilinear filtering uses the full supported anisotropy', () => {
  for (const level of [1, 4, 8, 16]) {
    const recorded = []
    const gl={
      TEXTURE_MIN_FILTER: 1,TEXTURE_MAG_FILTER: 2,LINEAR: 3,LINEAR_MIPMAP_LINEAR: 4,
      texParameteri: (...args) => recorded.push(args), texParameterf: (...args) => recorded.push(args)
    }
    filterTexture(gl, 0, {TEXTURE_MAX_ANISOTROPY_EXT:5}, level)
    assert.deepEqual(recorded,[[0,1,4],[0,2,3],[0,5,level]])
  }
})
