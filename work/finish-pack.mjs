// The fourth component of the packed normal is unused. Store an exact
// material index there. XYZ normal samples and floating positions stay
// untouched. The native vertex stage retrieves the common finish once.
import assert from 'node:assert/strict'
export function finishBook(){
  const table=new Map()
  return {
    index(mesh){
      const {data,count,stride}=mesh
      assert.equal(stride,28)
      const src=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
      const pixels=Buffer.alloc(20*count)
      for(let i=0;i<count;i++){
        const at=i*28
        assert.equal(src.readUInt16LE(at+18),0)
        const material=src.readBigUInt64LE(at+20)
        if(!table.has(material))table.set(material,table.size)
        const k=table.get(material)
        assert(k<64,'Native finish palette overflow')
        src.copy(pixels,i*20,at,at+18)
        pixels.writeUInt16LE(k,i*20+18)
      }
      return {...mesh,stride:20,data:pixels}
    },
    bytes(){
      const out=Buffer.alloc(table.size*8)
      for(const [material,id] of table)out.writeBigUInt64LE(material,id*8)
      return out
    },
  }
}
