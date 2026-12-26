// Diagnostic only. Compare passes on a moving lens and finish all GPU work
// before timing the next sample. These runs never count as match results.
const fs = require('node:fs')
async function costs() {
  const {gpu,gl,programs}=inspectScene()
  const {g,s,render}=debugGame()
  const pixel=new Uint8Array(4)
  const sync=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
  const drawing=gpu.draw, quad=gpu.quad
  let skip
  gpu.draw=function(p,...args){if(!skip.has(p))drawing(p,...args)}
  gpu.quad=function(p,...args){if(!skip.has(p))quad(p,...args)}
  const rows={}
  try {
    const cases=['all','bed','rails,frame','floor','lounge','glass,cellar,art,halo,shade','balls,contact','cue','room','resolveOnly']
    for (const view of ['aim','bar','map']) {
      if(view==='bar')Object.assign(s,{pitch:.14,zoom:.58})
      if(view==='map')s.top=true
      rows[view]={}
      for(let repeat=0;repeat<2;repeat++)for(const name of cases) {
        skip=new Set(name==='resolveOnly'?Object.values(programs):(name==='room'?'floor,lounge,glass,cellar,art,halo,shade':name).split(',').map(n=>programs[n]))
        const step=(i)=> {
          s.snap=true
          s.aim=.20*Math.sin(i*.048)
          render(g,s,.004)
        }
        for(let i=0;i<6;i++)step(i)
        sync()
        const start=performance.now()
        for(let i=0;i<84;i++)step(i)
        sync()
        const dt=(performance.now()-start)/84
        ;(rows[view][name]??=[]).push(+dt.toFixed(3))
      }
    }
  }finally{gpu.draw=drawing;gpu.quad=quad}
  return rows
}
module.exports=async (w)=>{
  const rows=await w.executeJavaScript('('+costs.toString()+')()')
  fs.writeFileSync('work/reports/render-cost.json',JSON.stringify(rows,null,2))
  console.log(JSON.stringify(rows))
}
