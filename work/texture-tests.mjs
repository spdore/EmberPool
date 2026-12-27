import {test} from 'node:test'
import assert from 'node:assert/strict'
import {packPixels} from './raster-pack.mjs'
import {unpackPixels} from '../app/engine/picture.mjs'

function roundTrip(width,height,pixel,thresholds){
  const data=Buffer.alloc(width*height*4)
  for(let i=0;i<width*height;i++)data.set(pixel(i%width,Math.floor(i/width),i),i*4)
  const bytes=packPixels({width,height,data},thresholds)
  const padded=Buffer.concat([Buffer.from([255]),bytes,Buffer.from([0])])
  const output=unpackPixels(padded.subarray(1,-1))
  assert.equal(output.width,width)
  assert.equal(output.height,height)
  assert.ok(Buffer.from(output.data.buffer).equals(data))
  return bytes
}
test('EPX1 preserves transparent colours, flat planes and minimal rows',()=>{
  assert.equal(roundTrip(2,1,()=>[15,52,255,0]).length,17)
  roundTrip(2,10,(x,y)=>[x,255-y,y*26, y%2?255:0])
  roundTrip(258,1,(x)=>[x,255-x,0,x%3])
  roundTrip(129,29,(x,y)=>[x+y,x+y+3,x+y+1,x%5?0:y*10])
})
test('EPX1 handles reference runs spanning many rows and byte boundaries',()=>{
  const rep=roundTrip(673,429,x=>[x*71,x*19,x,x&1?255:1],[3])
  assert.ok(rep.length<5000)
  roundTrip(71,501,(x,y,i)=>[i===0?2:1,i<655?3:8,x+y>100?255:0,i>33333?1:255],[255])
  for(const n of [5,65,66,67,193,194,195,16450])
    roundTrip(n>8192?10:n,n>8192?n/10:1,(x,y,i)=>[i?1:0,i?128:250,i%2,255],[3])
})
test('EPX1 handles incompressible samples, signed wrap and noisy gradients',()=>{
  let state=8291
  const rand=()=>((state=Math.imul(state,1664525)+1013904223|0)>>>24)
  roundTrip(143,117,()=>[rand(),rand(),rand(),rand()])
  roundTrip(375,5,(x,y)=>[rand(),x*2+(rand()&7),x*3-7*y,255])
})
test('EPX1 rejects inconsistent headers, truncated payloads and surplus bytes',()=>{
  const source=roundTrip(26,39,(x,y)=>[x*7,y*91,x+y,255])
  const bad=bytes=>assert.throws(()=>unpackPixels(bytes),/Invalid EPX1 texture/)
  for(const end of [0,3,9,10,17,67,79,84,source.length>>1,source.length-1])bad(source.subarray(0,end))
  for(const [offset,value] of [[0,0],[8,9],[9,11],[10,1],[23,12],[86,0]]){
    const copy=Buffer.from(source)
    copy[offset]=value
    bad(copy)
  }
  for(const lengthOffset of [11,15,19]){
    const copy=Buffer.from(source)
    copy.writeUInt32LE(0xffffffff,lengthOffset)
    bad(copy)
  }
  bad(Buffer.concat([source,Buffer.from([0])]))
  assert.throws(()=>packPixels({width:1,height:1,data:Buffer.alloc(4)}))
})

test('CSS background retains all RGBA samples, including zero-alpha RGB',async()=>{
  const {pngPixels}=await import('./archived-png.mjs')
  const {pngBlob}=await import('../app/engine/png-blob.mjs')
  const pixels=unpackPixels(roundTrip(103,115,(x,y)=>[x+y,x*9,y*11,x%9?y:0]))
  const blob=await pngBlob(pixels)
  assert.equal(blob.type,'image/png')
  const read=pngPixels(Buffer.from(await blob.arrayBuffer()))
  assert.equal(read.width,pixels.width)
  assert.equal(read.height,pixels.height)
  assert.ok(read.data.equals(Buffer.from(pixels.data.buffer)))
})
