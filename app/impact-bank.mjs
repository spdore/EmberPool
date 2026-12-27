// Two byte planes of zigzag-coded 16-bit differences. Keep the input
// samples exact, including wrap-around at the signed sample boundary.
export function readImpacts(bytes){
  const data=new DataView(bytes)
  if(data.getUint32(0,true)!==0x31584642)throw Error('Invalid sound bank')
  const count=data.getUint32(4,true),samples=new Map()
  const dec=new TextDecoder()
  let offset=8
  for(let i=0;i<count;i++){
    const key=dec.decode(new Uint8Array(bytes,offset,12)).replace(/\0+$/,'')
    const n=data.getUint32(offset+12,true)
    offset+=16
    if(!/^[a-zA-Z0-9]+$/.test(key)||samples.has(key)||n===0||offset+2*n>bytes.byteLength)
      throw Error('Invalid sound sample')
    const lo=new Uint8Array(bytes,offset,n),hi=new Uint8Array(bytes,offset+n,n)
    const pcm=new Int16Array(n)
    let v=0
    for(let j=0;j<n;j++){
      const d=lo[j]+(hi[j]<<8)
      v+=(d>>>1)^-(d&1)
      pcm[j]=v
    }
    samples.set(key,pcm)
    offset+=2*n
  }
  if(offset!==bytes.byteLength||!samples.has('cue')||!samples.has('hit'))throw Error('Incomplete sound bank')
  return samples
}
export async function loadImpacts(url,ac){
  const response=await fetch(url)
  if(!response.ok)throw Error('Sound bank unavailable')
  const entries=readImpacts(await response.arrayBuffer())
  const output=Object.create(null)
  for(const [name,pcm] of entries){
    const sample=ac.createBuffer(1,pcm.length,48000),channel=sample.getChannelData(0)
    for(let i=0;i<pcm.length;i++)channel[i]=pcm[i]/32768
    output[name]=sample
  }
  return output
}
