import {stride as sourceStride} from './mesh.mjs'

// The web uploader and the offline native packer share exactly the same
// position/normal bytes. Instanced furniture gets its paint per instance.
// On the cue and mirrored table the shader computes its own coordinates.
const wordsByKind={model:5,solid:7,full:9}
export function packedGeometry({data,indices,count},kind){
  const width=wordsByKind[kind]
  if(!Number.isInteger(width) || sourceStride!==36 || data.byteLength!==sourceStride*count || count>65535)
    throw Error('Unexpected vertex layout')
  const input=new Uint32Array(data.buffer,data.byteOffset,count*9)
  const out=new Uint32Array(count*width)
  const slots=new Uint32Array(1<<Math.ceil(Math.log2(Math.max(2,2*count))))
  const remap=new Uint16Array(count)
  const mask=slots.length-1
  let used=0
  // Keep the original vertex order for sequential access and compressible
  // runs. The hash selects a starting slot only. Confirm every bit on a hit.
  for(let i=0;i<count;i++){
    const at=i*9,base=used*width
    let hash=0
    for(let j=0;j<width;j++){
      const value=input[at+(width===7 && j>=5?j+2:j)]
      out[base+j]=value
      hash=Math.imul(hash^value,0x9e3779b1)
    }
    let slot=(hash^(hash>>>16))&mask
    while(slots[slot]){
      const previous=(slots[slot]-1)*width
      let k=0
      while(k<width && out[base+k]===out[previous+k])k++
      if(k===width)break
      slot=(slot+1)&mask
    }
    if(!slots[slot])slots[slot]=++used
    remap[i]=slots[slot]-1
  }
  const order=new Uint16Array(indices.length)
  for(let i=0;i<indices.length;i++){
    const v=indices[i]
    if(v>=count)throw Error('Invalid vertex index')
    order[i]=remap[v]
  }
  const stride=4*width
  return {data:new Uint8Array(out.buffer,0,used*stride),indices:order,count:used,stride}
}
