// CSS backgrounds take URLs. Wrap the exact unpremultiplied bytes in a
// standards-based PNG in the worker, without a lossy round trip via canvas.
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  let x=i
  for(let j=0;j<8;j++)x=(x>>>1)^(x&1?0xedb88320:0)
  return x
})
function chunk(name,data){
  const bytes=new Uint8Array(data.length+12)
  const view=new DataView(bytes.buffer)
  view.setUint32(0,data.length)
  for(let i=0;i<4;i++)bytes[4+i]=name.charCodeAt(i)
  bytes.set(data,8)
  let crc=-1
  for(let i=4;i<bytes.length-4;i++)crc=(crc>>>8)^crcTable[(crc^bytes[i])&255]
  view.setUint32(bytes.length-4,~crc)
  return bytes
}
export async function pngBlob({width,height,data}){
  const header=new Uint8Array(13)
  const view=new DataView(header.buffer)
  view.setUint32(0,width)
  view.setUint32(4,height)
  header[8]=8
  header[9]=6
  const stride=width*4
  const scan=new Uint8Array((stride+1)*height)
  for(let y=0;y<height;y++)scan.set(data.subarray(y*stride,(y+1)*stride),y*(stride+1)+1)
  const stream=new Blob([scan]).stream().pipeThrough(new CompressionStream('deflate'))
  const compressed=await new Response(stream).arrayBuffer()
  return new Blob([
    new Uint8Array([137,80,78,71,13,10,26,10]),
    chunk('IHDR',header),
    chunk('IDAT',new Uint8Array(compressed)),
    chunk('IEND',new Uint8Array(0)),
  ],{type:'image/png'})
}
