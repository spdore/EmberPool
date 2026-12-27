import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTable } from '../app/engine/table.mjs'
import { buildRoom, bottleProfile } from '../app/engine/room.mjs'
import { attributes, recordSize } from '../app/engine/instances.mjs'
import { bounds, frustum, visibleSet } from '../app/engine/bounds.mjs'
import { projection, writeCamera, project } from '../app/engine/camera.mjs'
import { stride } from '../app/engine/mesh.mjs'
import { table } from '../app/game.mjs'
import {packedGeometry} from '../app/engine/vertices.mjs'
import {buildCue} from '../app/engine/cue.mjs'
import {chalkMeshes} from '../app/chalk.mjs'
import {finishBook} from './finish-pack.mjs'

test('frustum agrees with the shifted perspective and orthographic projections',()=>{
  const view=new Float32Array(20),planes=new Float32Array(24)
  const viewport={width:1280,height:720}
  const records=[]
  for(let x=-4;x<=4;x++)for(let z=-6;z<=6;z++)records.push([x,.11,z,0])
  const batch=visibleSet({pos:[0,0,0],count:1,records})
  for(const ortho of [true,false])for(const shift of [-.37,0,.29]){
    const c=projection([.2,1.1,1.8],[.13,-.32,-1],[0,1,0],.64,16/9,ortho,shift)
    writeCamera(view,c)
    frustum(view,planes)
    batch.update(planes)
    const visible=[...batch.indices.slice(0,batch.count)]
    assert(visible.length>0 && visible.length<records.length)
    for(const [i,[x,y,z]] of records.entries()){
      const [u,v,d]=project(c,viewport,x,z,y)
      if(d>.012 && d<24 && u>=0 && u<=1280 && v>=0 && v<=720)assert(visible.includes(i))
      if(d<0 || d>24.1 || u< -5 || u>1285 || v< -5 || v>725)assert(!visible.includes(i))
    }
    assert.equal(batch.update(planes),false)
  }
})

test('culling keeps partial meshes, depth bounds and glass order across batch changes',()=>{
  const view=new Float32Array(20),planes=new Float32Array(24)
  const records=[[-1.2,0,-2,1,.3,.1,.1],[1.2,0,-2,1,.3,.1,.1],
    [-.96,0,-2,0],[.96,0,-2,0],[0,0,1,0],[0,0,-25,0],[0,0,-.005,0],
    [0,0,-.02,0],[0,0,-23.9,0],[0,0,-24.1,1,.1,.1,.1]]
  const batch=visibleSet({pos:[0,0,0],count:1,records})
  const check=(x,ids)=>{
    writeCamera(view,projection([x,0,0],[0,0,-1],[0,1,0],1,1,true))
    frustum(view,planes)
    assert.equal(batch.update(planes),true)
    assert.deepEqual([...batch.indices.slice(0,batch.count)],ids)
    assert.equal(batch.update(planes),false)
  }
  check(-.1,[0,1,2,7,8,9])
  check(.1,[0,1,3,7,8,9])
  check(10,[])
  check(0,[0,1,2,3,7,8,9])
})

test('room bounds enclose every instanced vertex after deformation',()=>{
  const room=buildRoom()
  let vertices=0
  for(const mesh of [...room.shell,...room.glass,room.boards,room.cellar]){
    const bottles=mesh===room.cellar,v=bounds(mesh,bottles)
    for(let i=0;i<mesh.records.length;i++){
      const j=(i>>3)*48+(i&7)
      const [x,y,z,kind,a,b,c,r]=mesh.records[i]
      for(let k=0;k<mesh.count;k++){
        let u=mesh.pos[9*k],h=mesh.pos[9*k+1],w=mesh.pos[9*k+2]
        const nx=mesh.normal[18*k+6]/32767,ny=mesh.normal[18*k+7]/32767,nz=mesh.normal[18*k+8]/32767
        if(bottles){
          const scale=h<.69?a:.04
          if(h>.5 && h<.8)h+=c-.62
          h*=b
          const rotated=scale*(u*kind-w*r)
          w=scale*(w*kind+u*r)
          u=rotated
        }else if(kind===1){
          u=Math.sign(u)*(a-r)+r*nx
          h=Math.sign(h)*(b-r)+r*ny
          w=Math.sign(w)*(c-r)+r*nz
        }else if(kind===2){
          const scale=a+(c-a)*h
          u*=scale;w*=scale;h*=b
        }else if(kind===3){
          u=a*(u-.25*nx)+b*nx
          h=a*(h-.25*ny)+b*ny
          w=a*(w-.25*nz)+b*nz
        }
        assert(x+u<=v[j] && x+u>=v[j+8])
        assert(y+h<=v[j+16] && y+h>=v[j+24])
        assert(z+w<=v[j+32] && z+w>=v[j+40])
        vertices++
      }
    }
  }
  assert(vertices>100000)
})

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
    // The end rail reaches the mirror plane without a seam under the logo.
    const joint=[]
    for(let i=0;i<frame.count;i++){
      const [x,y,z]=frame.pos.subarray(i*9,i*9+3)
      if(x===0 && y>.04 && z>t.l+.05 && z<t.l+.12)joint.push(i)
    }
    assert(joint.length>0)
    for(const i of joint)assert.equal(frame.normal[18*i+6],0)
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

test('native and web vertex layouts reuse only identical attributes and preserve all triangle corners',()=>{
  let before=0,after=0,triangles=0
  const materials=finishBook()
  function check(mesh,kind){
    const old=mesh.finish(),packed=packedGeometry(old,kind)
    assert.equal(packed.indices.length,old.indices.length)
    assert.equal(packed.stride,{model:20,solid:28,full:36}[kind])
    assert.ok(packed.count<=old.count)
    if(kind==='solid'){
      const painted=materials.index(packed),table=materials.bytes()
      const src=Buffer.from(packed.data.buffer,packed.data.byteOffset,packed.data.byteLength)
      assert.equal(painted.stride,20)
      assert.equal(painted.indices,packed.indices)
      for(let i=0;i<packed.count;i++){
        const v=painted.data.subarray(20*i,20*i+20)
        const offset=v.readUInt16LE(18)*8
        assert.ok(v.subarray(0,18).equals(src.subarray(28*i,28*i+18)))
        assert.ok(table.subarray(offset,offset+8).equals(src.subarray(28*i+20,28*i+28)))
      }
    }
    before+=old.data.byteLength
    after+=packed.data.byteLength
    triangles+=old.indices.length/3
    for(let i=0;i<old.indices.length;i++){
      const previous=old.indices[i]*36,current=packed.indices[i]*packed.stride
      assert.ok(packed.indices[i]<packed.count)
      for(let j=0;j<packed.stride;j++){
        const offset=kind==='solid'&&j>=20?8:0
        assert.equal(packed.data[current+j],old.data[previous+j+offset])
      }
    }
  }
  const room=buildRoom()
  for(const model of [...room.shell,...room.glass,room.boards])check(model,'model')
  for(const fixed of [room.paper,room.overhead,room.cellar])check(fixed,'full')
  for(const sn of [false,true]){
    const {bed,rails,frame,signs}=buildTable(table(sn))
    for(const quarter of [bed,rails,frame])check(quarter,'solid')
    check(signs,'full')
  }
  check(buildCue(),'solid')
  const chalk=chalkMeshes()
  check(chalk.block,'full')
  check(chalk.cue,'full')
  assert.ok(triangles>50000)
  assert.ok(after<before*.7)
})
test('vertex identity includes signed zero, material and UV seams when used',()=>{
  const data=new Uint8Array(36*4),indices=Uint16Array.of(0,1,2,0,2,3)
  data[36+3]=128
  data[72+20]=8
  data[108+33]=9
  const m={data,indices,count:4}
  assert.equal(packedGeometry(m,'model').count,2)
  assert.equal(packedGeometry(m,'solid').count,3)
  assert.equal(packedGeometry(m,'full').count,4)
  assert.throws(()=>packedGeometry({...m,indices:Uint16Array.of(4)},'full'))
})
