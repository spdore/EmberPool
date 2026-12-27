// Decode the lossless light map. There is no colour conversion in this
// path. Every output channel is an original 8-bit sample.
export function unpackPixels(bytes) {
  function invalid(){throw Error('Invalid EPX1 texture')}
  const size=bytes.byteLength,view=new DataView(bytes.buffer,bytes.byteOffset,size)
  if(size<17||view.getUint32(0,true)!==0x31585045)invalid()
  const width=view.getUint16(4,true),height=view.getUint16(6,true),flags=bytes[8]
  const n=width*height
  if(width<2||!height||width>8192||height>8192||n>8388608||(flags&~6))invalid()
  const plane=new Uint8Array(n),data=new Uint8ClampedArray(n*4)
  const table=new Uint32Array(10*2048)
  const dir=new Int8Array(511)
  for(let i=0;i<511;i++)dir[i]=Math.max(-2,Math.min(2,i-255))
  let at=9
  for(let j=0;j<4;j++){
    if(at+2>size)invalid()
    const groups=bytes[at++],limit=bytes[at++]
    if(!groups)plane.fill(limit)
    else {
      if(groups>10||limit<3||at+75>size)invalid()
      const codes=view.getUint32(at,true),bypass=view.getUint32(at+4,true)
      let state=view.getUint32(at+8,true)
      if(state<8388608||state>2147483647)invalid()
      const map=at+12
      for(let i=map;i<map+63;i++)if(bytes[i]>=groups)invalid()
      at=map+63
      for(let g=0;g<groups;g++){
        let fill=0
        const count=bytes[at++],start=g*2048
        if(!count || at+3*count>size)invalid()
        for(let k=0;k<count;k++){
          const v=bytes[at],f=view.getUint16(at+1,true)
          if(!f||fill+f>2048)invalid()
          for(let l=0;l<f;l++)table[start+fill+l]=(f<<19)|(l<<8)|v
          fill+=f
          at+=3
        }
        if(fill!==2048)invalid()
      }
      const end=at+codes,stop=end+bypass
      if(stop>size)invalid()
      let extra=end
      for(let i=0;i<n;){
        const a=i?plane[i-1]:0,b=i>=width?plane[i-width]:a
        const c=i>width?plane[i-width-1]:a,d=i>=width?plane[i-width+1]:a
        const key=dir[a-c+255]*25+dir[b-c+255]*5+dir[d-b+255]
        const code=table[bytes[map+Math.abs(key)]*2048+(state&2047)]
        state=(code>>>19)*(state>>>11)+((code>>>8)&2047)
        while(state<8388608){
          if(at===end)invalid()
          state=(state<<8)|bytes[at++]
        }
        const token=code&255
        if(token<127){
          const mid=a>b?(c>=a?b:c<=b?a:a+b-c):(c>=b?a:c<=a?b:a+b-c)
          const error=(token>>>1)^-(token&1)
          plane[i++]=key<0?mid-error:mid+error
        }else if(token===127){
          if(extra>=stop)invalid()
          plane[i++]=bytes[extra++]
        }else{
          let length=limit+(token&63)
          if((token&63)===62){
            let k=0,q
            do{
              if(extra>=stop||k>21)invalid()
              q=bytes[extra++]
              length+=(q&127)<<k
              k+=7
            }while(q&128)
          }
          const top=i+length
          if((token&63)===63||top>n||!i)invalid()
          if(token<192){
            plane.fill(a,i,top)
            i=top
          }else{
            if(i<width)invalid()
            if(length<=width){
              plane.copyWithin(i,i-width,top-width)
              i=top
            }else while(i<top){plane[i]=plane[i-width];i++}
          }
        }
      }
      if(state!==8388608 || at!==end || extra!==stop)invalid()
      at=stop
    }
    if(flags&(1<<j)){
      for(let i=0,k=j;i<n;i++,k+=4)data[k]=(plane[i]+data[k-1]-128)&255
    }else for(let i=0,k=j;i<n;i++,k+=4)data[k]=plane[i]
  }
  if(at!==size)invalid()
  return {width,height,data}
}
