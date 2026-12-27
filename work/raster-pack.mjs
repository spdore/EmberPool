// EPX1 lossless textures. Predict each byte from nearby decoded samples.
// Cluster similar residual distributions at build time. The game only
// needs a small context map, fixed rANS tables, and the previous row.
import {strict as assert} from 'node:assert'
const floor=Math.floor,abs=Math.abs,max=Math.max,min=Math.min
const scale=2048,lower=1<<23
const levels=new Int8Array(511)
for(let i=0;i<511;i++)levels[i]=min(2,max(-2,i-255))
const costs=Float64Array.from({length:65536},(_,i)=>i?i*Math.log2(i):0)
const cost=n=>n<65536?costs[n]:n*Math.log2(n)
function totals(a,b){
  let n=0,sum=0
  for(let i=0;i<256;i++){
    const f=a[i]+(b?b[i]:0)
    if(f){n+=f;sum+=cost(f)}
  }
  return cost(n)-sum
}
function cluster(rows){
  const groups=[],pairs=[]
  function add(f,members){
    const g={f,members,cost:totals(f),alive:true}
    for(const x of groups)if(x.alive){
      pairs.push({a:g,b:x,loss:totals(g.f,x.f)-g.cost-x.cost})
    }
    groups.push(g)
  }
  for(let k=0;k<rows.length;k++)if(rows[k].some(x=>x))add(rows[k],[k])
  for(let left=groups.length;left>1;left--){
    let best
    for(const p of pairs)if(p.a.alive&&p.b.alive&&(!best||p.loss<best.loss))best=p
    // A separate table has a header cost and a cache cost.
    if(left<=10 && best.loss>360)break
    const {a,b}=best
    a.alive=b.alive=false
    for(let i=0;i<256;i++)a.f[i]+=b.f[i]
    add(a.f,a.members.concat(b.members))
  }
  const tables=[],map=Buffer.alloc(63)
  for(const g of groups)if(g.alive){
    for(const key of g.members)map[key]=tables.length
    tables.push(normalize(g.f))
  }
  return {tables,map}
}
function normalize(counts){
  const countsSum=counts.reduce((a,b)=>a+b,0)
  const frequency=new Uint16Array(256),offset=new Uint16Array(256)
  let total=0
  for(let i=0;i<256;i++)if(counts[i]){
    total+=frequency[i]=max(1,Math.round(scale*counts[i]/countsSum))
  }
  const dir=total<scale?1:-1
  while(total!==scale){
    let best=-1,score=Infinity
    for(let i=0;i<256;i++)if(frequency[i] && frequency[i]+dir>0){
      const loss=counts[i]*(Math.log2(frequency[i])-Math.log2(frequency[i]+dir))
      if(loss<score){score=loss;best=i}
    }
    assert(best>=0)
    frequency[best]+=dir;total+=dir
  }
  const bytes=[0]
  for(let i=0,at=0;i<256;i++){
    const f=frequency[i]
    if(!f)continue
    offset[i]=at
    at+=f
    bytes[0]++
    bytes.push(i,f&255,f>>>8)
  }
  assert(bytes[0]>0&&bytes[0]<=255)
  return {frequency,offset,header:Buffer.from(bytes)}
}
function encode(plane,width,threshold){
  const rows=Array.from({length:63},()=>new Uint32Array(256))
  const tokens=new Uint16Array(plane.length),raw=Buffer.alloc(plane.length)
  let n=0,m=0,leftEnd=0,aboveEnd=0
  for(let i=0;i<plane.length;){
    const a=i?plane[i-1]:0,b=i>=width?plane[i-width]:a
    const c=i>width?plane[i-width-1]:a,d=i>=width?plane[i-width+1]:a
    const key=levels[a-c+255]*25+levels[b-c+255]*5+levels[d-b+255]
    let x=0,y=0,token
    // Reuse verified suffixes of runs shorter than the candidate threshold.
    // Each lookahead now scans the plane at most once per direction.
    if(i && plane[i]===a){
      leftEnd=max(leftEnd,i+1)
      while(leftEnd<plane.length&&plane[leftEnd]===a)leftEnd++
      x=leftEnd-i
    }
    if(i>=width && plane[i]===b){
      aboveEnd=max(aboveEnd,i+1)
      while(aboveEnd<plane.length&&plane[aboveEnd]===plane[aboveEnd-width])aboveEnd++
      y=aboveEnd-i
    }
    const length=max(x,y)
    if(length>=threshold){
      token=(y>x?192:128)+min(62,length-threshold)
      let v=length-threshold-62
      if(v>=0){
        while(v>=128){raw[m++]=128|(v&127);v>>>=7}
        raw[m++]=v
      }
      i+=length
    }else{
      const predicted=a>b?(c>=a?b:c<=b?a:a+b-c):(c>=b?a:c<=a?b:a+b-c)
      const delta=(key<0?predicted-plane[i]:plane[i]-predicted)<<24>>24
      token=(delta<<1)^(delta>>31)
      if(token>=127){token=127;raw[m++]=plane[i]}
      i++
    }
    rows[abs(key)][token]++
    tokens[n++]=abs(key)*256+token
  }
  const {map,tables}=cluster(rows)
  const coded=Buffer.alloc(2*n+8)
  let state=lower,at=coded.length
  for(let i=n-1;i>=0;i--){
    const t=tokens[i],table=tables[map[t>>>8]],v=t&255,f=table.frequency[v]
    while(state>=1048576*f){coded[--at]=state&255;state>>>=8}
    state=floor(state/f)*scale+state%f+table.offset[v]
  }
  const head=Buffer.alloc(14)
  head[0]=tables.length
  head[1]=threshold
  head.writeUInt32LE(coded.length-at,2)
  head.writeUInt32LE(m,6)
  head.writeUInt32LE(state,10)
  return Buffer.concat([head,map,...tables.map(t=>t.header),coded.subarray(at),raw.subarray(0,m)])
}
export function packPixels({width,height,data},thresholds=[4,56,255]){
  assert(Number.isInteger(width)&&Number.isInteger(height))
  assert(width>=2&&height>=1&&width<=8192&&height<=8192&&width*height<=8388608&&data.length===4*width*height)
  assert(thresholds.length && thresholds.every(t=>Number.isInteger(t)&&t>=3&&t<=255))
  const n=width*height,head=Buffer.alloc(9)
  head.write('EPX1')
  head.writeUInt16LE(width,4);head.writeUInt16LE(height,6)
  const pieces=[head],plane=new Uint8Array(n)
  for(let j=0;j<4;j++){
    let best,method=0
    for(let delta=0;delta<=+(j===1||j===2);delta++){
      for(let i=0,k=j;i<n;i++,k+=4)plane[i]=delta?data[k]-data[k-1]+128:data[k]
      if(plane.every(x=>x===plane[0])){
        best=Buffer.from([0,plane[0]])
        method=delta
        break
      }
      for(const threshold of thresholds){
        const bytes=encode(plane,width,threshold)
        if(!best || best.length>bytes.length){best=bytes;method=delta}
      }
    }
    head[8]|=method<<j
    pieces.push(best)
  }
  return Buffer.concat(pieces)
}
