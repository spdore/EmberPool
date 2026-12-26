const fs = require('fs'),
  esbuild = require('esbuild'),
  path = require('path')
fs.writeFileSync(
  'app/preview.html',
  fs.readFileSync('app/index.html', 'utf8').replace('src="bundle.js"', 'src="preview.js"'),
)
fs.writeFileSync(
  'app/review-scene.mjs',
  fs.readFileSync('app/scene.mjs', 'utf8') +
    `
window.inspectScene=()=>({room,game,deck,cue,active,tex,world,pickAim,frame,gpu,gl,canvas,viewport,programs})
window.project=(x,z,y=0)=>project(active,viewport,x,z,y)
`,
)
const test = `
import { scratches, labels, artwork, numbers } from './engine/paint.mjs'
window.paintMaterial=name=>({scratches,labels,artwork,numbers})[name]().toDataURL()
window.debugGame=()=>({g,s,panel,render,start,stage,fire,opponent,rotateAim,zoomLimits})
window.readAim=()=>[s.aim,s.pitch,s.fine,g.chalk,s.time]
window.pose=(mode)=>{
 const z=g.t.l;Object.assign(g.cue,{x:-.42,z:z-.063})
 Object.assign(s,{aim:.226,zoom:.49,pitch:.39,elev:0,orbit:0,side:0,high:0,snap:true})
 if(mode===1)Object.assign(s,{pitch:.086,zoom:.48})
 if(mode===2){s.elev=.94;s.pitch=.94;s.side=.65;selectMode(true)}
 if(mode===3){s.pitch=.2;s.orbit=1.04;s.zoom=1.02}
 if(mode===4){s.pitch=.28;s.orbit=-1.13;s.zoom=.63}
 if(mode===5){g.cue.z=z-g.t.r;s.zoom=.48;s.pitch=.1;s.aim=.08}
 if(mode===6){
   for(let p of g.b)if(p.n>0){p.off=true;p.view.drop=1}
   Object.assign(g.cue,{x:-.478,z:z-.084})
   const n9=g.b.find(p=>p.n===9), n4=g.b.find(p=>p.n===4)
   Object.assign(n9,{x:-.456,z:-.34,off:false})
   Object.assign(n4,{x:-.17,z:-.15,off:false})
   Object.assign(g.b.find(p=>p.n===8),{x:.48,z:.9,off:false})
   Object.assign(s,{pitch:.39,zoom:.49,aim:.226,power:.44})
 }
 controls()
}
`
esbuild.buildSync({
  entryPoints: ['app/opponent.mjs'],
  bundle: true,
  minify: true,
  outfile: 'app/opponent.js',
})
esbuild.buildSync({
  stdin: {
    contents:
      fs.readFileSync('app/main.mjs', 'utf8').replace("'./scene.mjs'", "'./review-scene.mjs'") +
      test,
    resolveDir: path.resolve('app'),
  },
  bundle: true,
  minify: true,
  outfile: 'app/preview.js',
})
