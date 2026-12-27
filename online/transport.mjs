import assert from 'node:assert/strict'
import { readFileSync,writeFileSync } from 'node:fs'
import { brotliCompressSync,constants,gzipSync } from 'node:zlib'
import { differences } from '../work/native-pack.mjs'
import { readImpacts } from '../app/impact-bank.mjs'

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
