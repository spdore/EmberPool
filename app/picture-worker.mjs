import {unpackPixels} from './engine/picture.mjs'
import {pngBlob} from './engine/png-blob.mjs'

self.onmessage=async ({data:{source,css}})=>{
  try{
    if(!css)self.postMessage(true)
    const image=unpackPixels(new Uint8Array(source))
    if(css)self.postMessage(await pngBlob(image))
    else self.postMessage(image,[image.data.buffer])
  }catch{
    self.postMessage(null)
  }
}
