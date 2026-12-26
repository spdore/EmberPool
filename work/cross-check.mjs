import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { Game,dt } from '../app/game.mjs'

const key=process.platform==='win32'?'work/bin/match-test.exe':'work/bin/match-test'
const rows=execFileSync(key,['fixtures'],{encoding:'utf8'}).trim().split(/\r?\n/)
let largest=0
for(const row of rows){
  const [m,id,s,steps,first,pots,triggered,turn,a,b,...positions]=row.split(' ').map(Number)
  const g=new Game(m===2,m===1)
  if(s){
    for(let i=3;i<g.b.length;i++)g.b[i].off=true
    for(const [i,x,z] of [[0,0,.5],[1,0,0],[2,.12,0]])Object.assign(g.b[i],{x,z})
    g.breaking=false
  }
  g.shoot(s?0:m===2?.023:0,s?.5:.87,0,0,0,id)
  while(g.step()){}
  const obs=[Math.round(g.shot.time/dt),g.shot.first,g.shot.pots.length,Math.round((g.shot.pulse?.time||0)/dt)]
  g.settle()
  assert.deepEqual([...obs,g.turn,...g.score],[steps,first,pots,triggered,turn,a,b],m+' '+id+' '+s)
  assert.equal(positions.length,2*g.b.length)
  for(const ball of g.b) {
    const x=(ball.off?0:ball.x)-positions[ball.id*2]
    const z=(ball.off?0:ball.z)-positions[ball.id*2+1]
    largest=Math.max(largest,Math.hypot(x,z))
  }
}
console.log(rows.length+' cross-engine fixtures, max final difference in metres '+largest)
assert(largest<1e-5)
