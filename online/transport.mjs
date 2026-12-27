import assert from 'node:assert/strict'
import { readFileSync,writeFileSync } from 'node:fs'
import { brotliCompressSync,constants,gzipSync } from 'node:zlib'
import { differences } from '../work/native-pack.mjs'
import { readImpacts } from '../app/impact-bank.mjs'

// The desktop ICO already contains the seven original PNGs. Expose the
// individual sizes so a tab need not request every resolution in the file.
export function tabIcons(ico){
  assert(ico.length>=6 && ico.readUInt32LE(0)===65536)
  const count=ico.readUInt16LE(4)
  assert(count && ico.length>=6+16*count)
  const icons=[]
  for(let i=0;i<count;i++){
    const k=6+16*i,w=ico[k]||256,h=ico[k+1]||256
    const size=ico.readUInt32LE(k+8),at=ico.readUInt32LE(k+12)
    assert(size>=24 && at>=6+16*count && at+size<=ico.length)
    const bytes=ico.subarray(at,at+size)
    assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a')
    assert.equal(bytes.readUInt32BE(16),w)
    assert.equal(bytes.readUInt32BE(20),h)
    icons.push({size:w+'x'+h,bytes})
  }
  return icons
}

export function storeImpacts(source,dest){
  const clips=Object.entries(JSON.parse(readFileSync(source,'utf8')))
  const header=Buffer.alloc(8)
  header.write('BFX1')
  header.writeUInt32LE(clips.length,4)
  const parts=[header]
  for(const [key,value] of clips){
    const pcm=Buffer.from(value,'base64')
    assert(pcm.length>0 && pcm.length%2===0 && key.length<=12)
    const item=Buffer.alloc(16),n=pcm.length/2
    item.write(key)
    item.writeUInt32LE(n,12)
    const samples=Buffer.alloc(pcm.length)
    differences(samples,pcm,0,n)
    parts.push(item,samples)
  }
  const bank=Buffer.concat(parts)
  const check=readImpacts(bank.buffer.slice(bank.byteOffset,bank.byteOffset+bank.length))
  for(const [key,value] of clips)
    assert.deepEqual(Buffer.from(check.get(key).buffer),Buffer.from(value,'base64'),key)
  writeFileSync(dest,bank)
}

export function precompress(files) {
  for(const file of files){
    const raw=readFileSync(file)
    const br=brotliCompressSync(raw,{params:{[constants.BROTLI_PARAM_QUALITY]:10}})
    const gzip=gzipSync(raw,{level:9})
    writeFileSync(file+'.br',br)
    writeFileSync(file+'.gz',gzip)
  }
}
