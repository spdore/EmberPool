import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTable } from '../app/engine/table.mjs'
import { buildRoom, bottleProfile } from '../app/engine/room.mjs'
import { attributes, recordSize } from '../app/engine/instances.mjs'
import { stride } from '../app/engine/mesh.mjs'
import { table } from '../app/game.mjs'

function checkMesh(mesh) {
  const {data,indices,count}=mesh.finish()
  assert.equal(data.byteLength,count*stride)
  assert.equal(indices.length%3,0)
  for(const i of indices)assert(i<count)
  for(let j=0;j<count;j++){
    for(const k of [0,1,2,5,6])assert(Number.isFinite(mesh.pos[9*j+k]))
    const i=j*18+6
    const n=Math.hypot(...mesh.normal.subarray(i,i+3))
    assert(n>32763 && n<32771,'invalid normal at '+j+' '+n)
  }
  if(mesh.records){
    assert.equal(attributes(mesh.records).byteLength,recordSize*mesh.records.length)
    for(const row of mesh.records)assert(row.flat().every(Number.isFinite))
  }
}
test('one bottle mesh, four glasses, three foils and sixteen labels',()=>{
  const room=buildRoom()
  const groups=[...room.shell,...room.glass,room.cellar,room.boards,room.paper]
  groups.forEach(checkMesh)
  assert.equal(room.boards.records.length,300)
  assert.equal(room.cellar.records.length,149)
  assert.equal(room.cellar.count,147)
  assert.equal(room.cellar.length/3,256)
  assert.equal(new Set(room.cellar.records.map(r=>r[8][4])).size,12)
  assert.equal(new Set(room.cellar.records.map(r=>r[8][7])).size,16)
  assert(groups.reduce((sum,m)=>sum+m.count,0)<7000)
})
test('all 149 bottles share the foot, shoulder, throat, foil and closed lip',()=>{
  const {cellar}=buildRoom()
  let offset=0
  for(const [height,r,sides] of bottleProfile) {
    for(let j=0;j<=sides;j++) {
      const k=9*(offset+j)
      assert(Math.abs(Math.hypot(cellar.pos[k],cellar.pos[k+2])-r)<1e-6)
      assert(Math.abs(cellar.pos[k+1]-height)<1e-6)
      assert(Math.abs(cellar.pos[k+5]-j/sides)<1e-6)
    }
    offset+=sides+1
  }
  for(const row of cellar.records) {
    const neck=row[6]
    const shape=bottleProfile.map(([h,r])=>[(h>.5 && h<.8?h+neck-.62:h)*row[5],r*(h<.69?row[4]:.04)])
    for(let i=1;i<shape.length;i++)assert(shape[i][0]>shape[i-1][0])
    assert.equal(shape[1][1],row[4])
    assert(Math.abs(shape[7][1]-.018)<1e-8)
  }
})
for(const sn of [false,true]){
  test((sn?'snooker':'eight ball')+' quarter has clean cuts at all six physical pockets',()=>{
    const t=table(sn)
    const {bed,rails,frame,signs}=buildTable(t)
    for(const mesh of [bed,rails,frame,signs])checkMesh(mesh)
    for(const mesh of [bed,frame]){
      const p=mesh.pos
      for(let i=0;i<mesh.count*9;i+=9) {
        if(mesh===frame && p[i+1]<.04)continue
        for(const q of t.pockets){
          const dist=Math.hypot(Math.abs(q.x)-p[i],Math.abs(q.z)-p[i+2])
          assert(dist>=q.R+.00899)
        }
      }
    }
    const ideal=(t.w+.101)*(t.l+.101)*4-t.pockets.reduce((s,q)=>s+Math.PI*(q.R+.009)**2,0)
    let area=0
    for(let j=0;j<bed.length;j+=3){
      const [a,b,c]=bed.indices.slice(j,j+3).map(i=>9*i)
      const p=bed.pos
      area+=Math.abs((p[b]-p[a])*(p[c+2]-p[a+2])-(p[c]-p[a])*(p[b+2]-p[a+2]))*.5
    }
    assert(Math.abs(area*4-ideal)<.00003)
  })
}
