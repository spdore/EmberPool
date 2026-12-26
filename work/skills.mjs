import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game,dt } from '../app/game.mjs'
import { available,cards,strategy } from '../app/skills.mjs'
import { forecast } from '../app/guides.mjs'
import { effect } from '../app/engine/effects.mjs'

function scenario() {
  const g=new Game(false,true)
  g.breaking=false
  for(const b of g.b)b.off=b.id>2
  Object.assign(g.cue,{x:0,z:.5})
  Object.assign(g.b[1],{x:0,z:0})
  Object.assign(g.b[2],{x:.12,z:0})
  return g
}
function hit(id,g=scenario()) {
  g.shoot(0,.5,0,0,0,id)
  while(g.step()&&!g.shot.hitId){}
  assert.equal(g.shot.hitId,1)
  return g
}
test('No card use in classic modes, corrupt requests or unaffordable shots',()=>{
  for(const g of [new Game(true,true),new Game(),new Game(true)]){
    assert(!g.arcade)
    assert.throws(()=>g.shoot(0,.5,0,0,0,1),RangeError)
    assert.equal(g.cue.vz,0)
  }
  const g=scenario()
  for(const fake of [-1,4.2,8,'2',true,null,Infinity,NaN,{},[]]){
    assert(!available(g,fake))
    assert.throws(()=>g.shoot(0,.5,0,0,0,fake),RangeError)
  }
  g.energy[0]=0
  assert.throws(()=>g.shoot(0,.5,0,0,0,3),RangeError)
  assert.equal(strategy(g),0)
})
test('shockwave moves neighbours except black, stays single-use through secondary contacts',()=>{
  const g=hit(1)
  assert(g.b[2].vx>0)
  const when=g.shot.pulse.time
  assert(effect(g,{phase:'roll'}))
  for(let i=0;i<250;i++)g.step()
  assert.equal(g.shot.pulse.time,when)
  assert(!effect(g,{phase:'roll'}))
  const b=scenario()
  b.b[2].n=8
  hit(1,b)
  assert.equal(b.b[2].vx,0)
})
test('stop removes white spin, draw reverses the incoming motion',()=>{
  const stop=hit(2),back=hit(4),regular=hit(0)
  assert.equal(Math.hypot(stop.cue.vx,stop.cue.vz,stop.cue.rz,stop.cue.spin),0)
  assert(back.cue.vz>.1 && regular.cue.vz<0)
  assert.equal(stop.b[1].vz,regular.b[1].vz)
})
test('tide only affects the first legal target in range and expires at 1.8 s',()=>{
  for(const t of [.04,1.8+dt]) {
    const g=hit(3)
    g.shot.time=g.shot.pulse.time+t
    Object.assign(g.b[1],{x:g.t.w-.13,z:0,vx:0,vz:0,rx:0,rz:0})
    g.step()
    assert.equal(g.b[1].vx>0,t<1.8)
    assert.equal(g.b[2].vx,0)
  }
})
test('wrong first ball still charges, neither triggers nor refunds energy on foul',()=>{
  const g=scenario()
  g.groups=[1,0]
  hit(1,g)
  assert.equal(g.shot.pulse,undefined)
  assert.equal(g.b[2].vx,0)
  const result=g.settle()
  assert(result.foul)
  assert.equal(g.energy[0],0)
  assert.equal(g.cool[0][1],2)
  assert.equal(g.cool[1][1],0)
})
test('cooldown advances only on own shots, legal shot restores one pip up to five',()=>{
  const g=scenario()
  for(let n=0;n<6;n++) {
    g.turn=0
    g.shoot(0,.3,0,0,0,n===0?2:0)
    g.shot.first=1
    g.shot.rails.add(0)
    g.settle()
    assert.equal(g.cool[0][2],Math.max(0,cards[2].rest-n))
    assert.equal(g.energy[0],Math.min(5,2+n))
    assert.equal(g.energy[1],3)
  }
})
test('previews leave live game unchanged, repeated runs agree',()=>{
  const g=scenario(),before=JSON.stringify(g)
  for(let i=1;i<=4;i++){
    const args=[0,.5,.1,.2,0,i]
    const a=forecast(g.fork(),args),b=forecast(g.fork(),args)
    assert.deepEqual(a,b)
    assert(a.length>0 && a.every(Number.isFinite))
    assert.equal(JSON.stringify(g),before)
  }
})
