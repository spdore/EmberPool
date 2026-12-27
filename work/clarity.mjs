import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameSize, filterTexture } from '../app/clarity.mjs'
import { background, coverage } from '../app/engine/retained.mjs'
import { frameFloats } from '../app/engine/gpu.mjs'
import { projection, writeCamera } from '../app/engine/camera.mjs'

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
test('4K static frames resolve the existing colour without a second framebuffer',()=>{
  const noop=()=>{}
  const passes=[]
  const cache=background({
    createVertexArray:noop,createBuffer:noop,bindVertexArray:noop,bindBuffer:noop,
    enableVertexAttribArray:noop,vertexAttribPointer:noop,vertexAttribDivisor:noop,
    bindFramebuffer:noop,useProgram:p=>passes.push(p),drawArrays:noop
  })
  const table={},view=new Float32Array(frameFloats)
  const draw=(moving=false)=>{
    const reused=cache.begin(view,table,null,null,null,moving)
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
  assert.equal(draw(true),false)
  assert.equal(draw(),false) // first clean frame after an effect
  assert.equal(draw(),true)
  cache.resize(7680,4320,false)
  assert.equal(draw(),false)
  assert.deepEqual(passes,Array(9).fill('full'))
  assert.equal(cache.stats.bytes,0)
  assert.equal(cache.stats.captures,0)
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
