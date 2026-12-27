// Lossless PNG repacking, build time only. Keep pixel format, dimensions,
// color information and all ancillary chunks. Verify samples before use.
import { crc32, inflateSync, deflateSync } from 'node:zlib'
import { strict as assert } from 'node:assert'
import { mkdirSync,readFileSync,writeFileSync,existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

function read(data){
  assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  const w=data.readUInt32BE(16),h=data.readUInt32BE(20),kind=data[25]
  if(data[24]!==8 || (kind!==2 && kind!==6)||data[28]!==0)return null
  const channels=kind===2?3:4, pitch=w*channels
  const pieces=[]
  let first=0,last=0
  for(let off=8;off<data.length;){
    const len=data.readUInt32BE(off),end=off+12+len
    if(data.toString('ascii',off+4,off+8)==='IDAT'){
      if(!first)first=off
      else assert.equal(off,last)
      last=end
      pieces.push(data.subarray(off+8,end-4))
    }
    off=end
  }
  const encoded=inflateSync(Buffer.concat(pieces))
  assert.equal(encoded.length,(pitch+1)*h)
  const bytes=Buffer.alloc(encoded.length)
  for(let y=0,off=1;y<h;y++,off+=pitch+1){
    const filter=encoded[off-1]
    assert.ok(filter<=4)
    for(let x=0,i=off;x<pitch;x++,i++){
      const a=x<channels?0:bytes[i-channels], b=y?bytes[i-pitch-1]:0
      const c=y && x>=channels?bytes[i-pitch-1-channels]:0
      bytes[i]=encoded[i]+predict(filter,a,b,c)
    }
  }
  return {bytes,encoded,channels,h,pitch,first,last}
}
// The custom raster stream is only used on plain, non-interlaced assets.
// Keep the source PNG when colour metadata would need interpretation.
export function pngPixels(source){
  const image=read(source)
  if(!image || image.first!==33 || image.last+12!==source.length)return null
  const {channels,pitch,h,bytes}=image
  const width=pitch/channels,data=Buffer.alloc(width*h*4)
  for(let y=0;y<h;y++){
    const row=(pitch+1)*y+1
    if(channels===4)bytes.copy(data,y*pitch,row,row+pitch)
    else for(let x=0;x<width;x++){
      const p=row+3*x,j=4*(y*width+x)
      data[j]=bytes[p];data[j+1]=bytes[p+1];data[j+2]=bytes[p+2];data[j+3]=255
    }
  }
  return {width,height:h,data}
}
function predict(filter,a,b,c){
  if(!filter)return 0
  if(filter===1)return a
  if(filter===2)return b
  if(filter===3)return (a+b)>>>1
  const l=Math.abs(b-c),u=Math.abs(a-c),d=Math.abs(a+b-2*c)
  return l<=u && l<=d?a:u<=d?b:c
}
function encode(image,method){
  const {bytes,pitch,h,channels}=image
  if(method<0)return image.encoded
  const out=Buffer.alloc(bytes.length)
  for(let y=0,off=1;y<h;y++,off+=pitch+1){
    out[off-1]=method
    for(let x=0,i=off;x<pitch;x++,i++){
      const a=x<channels?0:bytes[i-channels],b=y?bytes[i-pitch-1]:0
      const c=y && x>=channels?bytes[i-pitch-1-channels]:0
      out[i]=bytes[i]-predict(method,a,b,c)
    }
  }
  return out
}
export function archivePNG(source,methods=[-1,0,1,2,4]){
  const image=read(source)
  if(!image)return source
  let best
  for(const filter of methods){
    const data=deflateSync(encode(image,filter),{level:9,memLevel:9})
    if(!best||data.length<best.length)best=data
  }
  if(best.length+12>=image.last-image.first)return source
  const chunk=Buffer.alloc(best.length+12)
  chunk.writeUInt32BE(best.length)
  chunk.write('IDAT',4)
  best.copy(chunk,8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4,chunk.length-4)),chunk.length-4)
  const result=Buffer.concat([source.subarray(0,image.first),chunk,source.subarray(image.last)])
  assert.ok(read(result).bytes.equals(image.bytes),'PNG recompression must preserve all samples')
  return result
}
// Cache successful build products by byte content, never by user's paths.
export function packedImage(file,cache){
  const source=readFileSync(file)
  const digest=data=>createHash('sha256').update(data).digest('hex')
  const name=join(cache,digest(source)+'.bin')
  if(existsSync(name)){
    const blob=readFileSync(name)
    if(blob.length>=64 && digest(blob.subarray(64))===blob.toString('ascii',0,64))return blob.subarray(64)
  }
  const bytes=archivePNG(source)
  mkdirSync(cache,{recursive:true})
  writeFileSync(name,Buffer.concat([Buffer.from(digest(bytes)),bytes]))
  return bytes
}
