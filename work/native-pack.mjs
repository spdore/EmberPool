// Ember resource bytecode. Group independent attributes without quantizing
// floats, delta-code counts, and compress all the little runs together.
// No loss of low mantissa bits and no third-party runtime decoder.
const align = n => (n+7)&~7
const u32 = (...values) => {
  const bytes=Buffer.alloc(4*values.length)
  values.forEach((v,i)=>bytes.writeUInt32LE(v>>>0,i*4))
  return bytes
}
function columns(dst,src,offset,n,stride) {
  for(let c=0;c<stride;c++)for(let i=0;i<n;i++)
    dst[offset+c*n+i]=src[offset+i*stride+c]
}
// Delta coding is modulo 65536, including PCM transitions through ±32768.
export function differences(dst,src,offset,n,stride=2) {
  let last=0
  for(let i=0;i<n;i++){
    const v=src.readUInt16LE(offset+i*stride)
    const d=(v-last)<<16>>16
    const code=(d<<1)^(d>>31)
    dst[offset+i]=code
    dst[offset+n+i]=code>>>8
    last=v
  }
}
function transform(src,mode){
  if(!mode)return src
  const dst=Buffer.from(src)
  if(mode===1){
    const n=src.readUInt32LE(0),indices=src.readUInt32LE(4),items=src.readUInt32LE(12)
    const stride=src.readUInt16LE(10)||36
    if(![20,28,36].includes(stride))throw Error('Vertex stride')
    const at=16+stride*n,inst=at+((2*indices+3)&~3)
    if(inst+40*items+96*Math.ceil(items/8)!==src.length)throw Error('Mesh data length')
    columns(dst,src,16,n,stride)
    differences(dst,src,at,indices)
    columns(dst,src,inst,items,40)
  }else if(mode===2)differences(dst,src,0,src.length/2)
  else if(mode===3){
    const n=(src.length-4)/6
    columns(dst,src,4,n,6)
    differences(dst,src,4,n,6)
  }else throw Error('Archive layout')
  return dst
}
// 1..128 literals or a 4+ byte match with an 8 or 16 bit distance.
// Keep a short chain of alternatives for repeating rows and mesh seams.
function runs(src){
  const table=new Int32Array(1<<19).fill(-1),links=new Int32Array(65536)
  const out=Buffer.alloc(src.length*2+128)
  let pos=0,begin=0,write=0
  const literals=end=>{
    while(begin<end){
      const n=Math.min(end-begin,128)
      out[write++]=n-1
      src.copy(out,write,begin,begin+n)
      write+=n
      begin+=n
    }
  }
  const insert=i=>{
    const k=Math.imul(src.readUInt32LE(i),0x9e3779b1)>>>13
    const prev=table[k]
    links[i&65535]=prev
    table[k]=i
    return prev
  }
  while(pos+4<=src.length){
    let left=insert(pos),best=3,back=0
    for(let tries=0;tries<16 && left>=0 && pos-left<=65535;tries++){
      if(src[left+best]===src[pos+best] && src.readUInt32LE(left)===src.readUInt32LE(pos)){
        let n=4
        while(pos+n<src.length&&src[pos+n]===src[left+n])n++
        if(n>best){
          best=n;back=pos-left
          if(best>=512 || pos+best===src.length)break
        }
      }
      left=links[left&65535]
    }
    if(!back){pos++;continue}
    literals(pos)
    out[write++]=(back<257?128:192)+Math.min(63,best-4)
    out[write++]=back-1
    if(back>=257)out[write++]=(back-1)>>>8
    if(best>=67){
      let extra=best-67
      while(extra>=128){out[write++]=128|(extra&127);extra>>>=7}
      out[write++]=extra
    }
    const end=pos+best
    for(let j=pos+1;j<end && j+4<=src.length;j++)insert(j)
    begin=pos=end
  }
  literals(src.length)
  return out.subarray(0,write)
}
// Static, 12-bit rANS table. The inverse table fits in the L1 data cache.
function entropy(stream) {
  const freq=new Uint32Array(256),base=new Uint32Array(256)
  for(const byte of stream)freq[byte]++
  let total=0,largest=0
  for(let i=0;i<256;i++){
    const f=freq[i]
    freq[i]=f?Math.max(1,Math.round(f*4096/stream.length)):0
    if(freq[i]>freq[largest])largest=i
    total+=freq[i]
  }
  // Distribute any rounding surplus without deleting a rare symbol.
  while(total>4096){
    for(let j=0;j<256&&total>4096;j++){
      const i=(j+largest)&255
      if(freq[i]>1){freq[i]--;total--}
    }
  }
  freq[largest]+=4096-total
  const header=Buffer.alloc(516)
  for(let i=0,t=0;i<256;i++){
    header.writeUInt16LE(freq[i],2*i)
    base[i]=t
    t+=freq[i]
  }
  const out=Buffer.alloc(stream.length*2+16)
  let state=1<<23,w=out.length
  for(let j=stream.length-1;j>=0;j--){
    const symbol=stream[j],f=freq[symbol]
    while(state>=524288*f){out[--w]=state&255;state>>>=8}
    state=Math.floor(state/f)*4096+state%f+base[symbol]
  }
  header.writeUInt32LE(state,512)
  return Buffer.concat([header,out.subarray(w)])
}
export function packNative(entries,layouts=new Map()){
  const plain=[],packed=[]
  let raw=0,expanded=0
  for(const [name,value] of entries){
    if(!value.length||name.length>=28||value.length>=1<<26)throw Error('Resource bounds')
    const mode=layouts.get(name)??0
    const header=Buffer.alloc(32)
    header.write(name)
    header.writeUInt32LE(value.length+mode*0x10000000,28)
    // Textures are already independently compressed. Leave them mapped in
    // the executable, with no second allocation or startup decompression.
    const keep=value.readUInt32LE(0)===0x474e5089 || value.readUInt32LE(0)===0x31585045
    const dst=keep?plain:packed
    dst.push(header,transform(value,mode),Buffer.alloc(align(value.length)-value.length))
    if(keep)raw+=32+align(value.length)
    else expanded+=32+align(value.length)
  }
  const lz=runs(Buffer.concat(packed)),codes=entropy(lz)
  const meta=u32(expanded,lz.length,codes.length,raw,entries.size,0)
  const out=Buffer.concat([Buffer.from('EMBER03\0'),meta,...plain,codes])
  console.log('Mesh, shaders & audio: '+expanded+' -> '+lz.length+' -> '+codes.length+' bytes')
  return out
}
