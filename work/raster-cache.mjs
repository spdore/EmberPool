import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {pngPixels,packedImage} from './archived-png.mjs'
import {packPixels} from './raster-pack.mjs'
import {unpackPixels} from '../app/engine/picture.mjs'

const digest=data=>createHash('sha256').update(data).digest('hex')
const version=digest(readFileSync(new URL('./raster-pack.mjs',import.meta.url))).slice(0,10)
export function textureFile(file,cache){
  const png=packedImage(file,cache)
  const path=join(cache,version+'-'+digest(png)+'.epx')
  const check=process.env.CHECK_PACK==='1'
  let source,encoded
  if(existsSync(path)){
    const blob=readFileSync(path)
    if(blob.length>=64 && blob.toString('ascii',0,64)===digest(blob.subarray(64))){
      if(blob.length===64)return png
      encoded=blob.subarray(64)
    }
  }
  if(!encoded){
    source=pngPixels(png)
    if(!source || source.width<2 || source.width>8192 || source.height>8192 || source.width*source.height>8388608)return png
    encoded=packPixels(source)
    // Small wins rarely justify decoding a large, mostly transparent atlas.
    if(encoded.length+2048>=png.length || encoded.length>.93*png.length){
      writeFileSync(path,digest(Buffer.alloc(0)))
      return png
    }
  }
  if(source||check){
    source??=pngPixels(png)
    const decoded=unpackPixels(encoded)
    assert.equal(decoded.width,source.width,file)
    assert.equal(decoded.height,source.height,file)
    assert(source.data.equals(Buffer.from(decoded.data.buffer)),'Texture changed: '+file)
    mkdirSync(cache,{recursive:true})
    writeFileSync(path,Buffer.concat([Buffer.from(digest(encoded)),encoded]))
  }
  return encoded
}
