// Offline asset compiler. The native executable contains no browser runtime.
import fs from 'node:fs'
import { buildRoom } from '../app/engine/room.mjs'
import { buildTable } from '../app/engine/table.mjs'
import { buildCue } from '../app/engine/cue.mjs'
import { chalkMeshes } from '../app/chalk.mjs'
import { attributes } from '../app/engine/instances.mjs'
import { bounds } from '../app/engine/bounds.mjs'
import { table } from '../app/game.mjs'
import { sessions, arrange } from '../app/sessions.mjs'
import { packNative } from './native-pack.mjs'
import { textureFile } from './raster-cache.mjs'
import { packedGeometry } from '../app/engine/vertices.mjs'
import { finishBook } from './finish-pack.mjs'

const out='work/native'
fs.mkdirSync(out,{recursive:true})
// Rasterize only the characters used by the local interface on startup.
// No system font data is copied into the asset archive.
const alphabet=new Set(Array.from({length:95},(_,i)=>32+i))
for(const [title] of sessions)for(const ch of title)alphabet.add(ch.charCodeAt(0))
for(const file of fs.readdirSync('native').filter(name=>name.endsWith('.h')).sort()){
  const source=fs.readFileSync('native/'+file,'utf8')
  for(const [,line] of source.matchAll(/L"([^"\n]*)"/gu))
    for(const ch of line)if(ch.charCodeAt(0)>126)alphabet.add(ch.charCodeAt(0))
}
fs.writeFileSync(out+'/alphabet.h','static const unsigned short alphabet[]={'+[...alphabet].join(',')+'};\n')
const entries=new Map()
const layouts=new Map()
const binary=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
function add(name,buffer,layout=0) {
  if(entries.has(name)||name.length>=28)throw Error(name)
  entries.set(name,buffer)
  layouts.set(name,layout)
}
// Each event is 6 bytes: absolute tick, voice, pitch, length and velocity.
// Audio is generated on the target CPU. No rendered music is shipped.
const names=[]
for(let i=0;i<sessions.length;i++){
  const {title,bpm,events,ticks}=arrange(i)
  const notes=Buffer.alloc(4+events.length*6)
  notes.writeUInt16LE(bpm)
  notes.writeUInt16LE(ticks,2)
  for(const [j,[tick,...args]] of events.entries()){
    notes.writeUInt16LE(tick,4+j*6)
    notes.set(args,6+j*6)
  }
  add('session'+i,notes,3)
  names.push('L'+JSON.stringify(title))
}
fs.writeFileSync(out+'/setlist.h','static const wchar_t *const setlist[]={'+names.join(',')+'};\n')
for(const [key,pcm] of Object.entries(JSON.parse(fs.readFileSync('online/impacts.json','utf8'))))
  add('fx-'+key,Buffer.from(pcm,'base64'),2)
let originalBytes=0,packedBytes=0
const finishes=finishBook()
function mesh(name,m,instances=1,kind='full') {
  const geometry=m.finish()
  const packed=packedGeometry(geometry,kind)
  const {data,indices,count,stride}=kind==='solid'?finishes.index(packed):packed
  originalBytes+=geometry.data.byteLength
  packedBytes+=data.byteLength
  const n=m.records?.length||0
  const header=new Uint32Array([count,indices.length,(stride<<16)|instances,n])
  const parts=[binary(header),binary(data),binary(indices),Buffer.alloc(-indices.byteLength&3)]
  if(n){
    // Outward rounding applies only to culling boxes. The draw data stays
    // full precision. Each block packs eight instances into 96 bytes.
    const boxes=bounds(m,name==='bottles')
    const fixed=Int16Array.from(boxes,(v,i)=>{
      const k=(i&8?Math.floor:Math.ceil)(v*2048)
      if(!Number.isFinite(k)||k<-32768||k>32767)throw Error('Bounds outside room: '+name)
      return k
    })
    parts.push(binary(attributes(m.records)),binary(fixed))
  }
  add(name,Buffer.concat(parts),1)
}
function stamps(name,s) {add(name,binary(new Float32Array(s)))}
const room=buildRoom()
for(const name of ['shell','glass'])room[name].forEach((m,k)=>mesh(name+k,m,1,'model'))
mesh('bottles',room.cellar)
mesh('boards',room.boards,1,'model')
for(const name of ['paper','overhead'])mesh(name,room[name])
stamps('roomShades',room.shadows)
stamps('glow',room.halos)
mesh('cue',buildCue(),1,'solid')
const chalk=chalkMeshes()
mesh('block',chalk.block)
mesh('tip',chalk.cue)
for(const sn of [0,1]){
  const t=table(!!sn)
  const deck=buildTable(t)
  for(const name of ['bed','rails','frame'])mesh(name+sn,deck[name],4,'solid')
  mesh('signs'+sn,deck.signs)
  stamps('deckShades'+sn,deck.shades)
}
add('finishes',finishes.bytes())
console.log('Vertex streams:',originalBytes,'->',packedBytes,'bytes +',finishes.bytes().length/8,'finishes')
const shaders=fs.readFileSync(out+'/entries.txt','ascii').trim().split(/\s+/).map(n=>n+'.cso').sort()
if(!shaders.length)throw Error('Compile native shaders first')
for(const name of shaders)add(name.slice(0,-4),fs.readFileSync(out+'/shaders/'+name))
const imageCache='work/native/png-cache'
const originalImages=[]
function picture(name,file){
  const data=textureFile(file,imageCache)
  add(name,data)
  if(process.env.CHECK_PACK && data.toString('ascii',0,4)==='EPX1'){
    const png=fs.readFileSync(file),header=Buffer.alloc(32)
    header.write(name)
    header.writeUInt32LE(png.length,28)
    originalImages.push(header,png)
  }
}
for(const name of ['numbers','artwork','labels','scratches','controls'])picture(name,out+'/art/'+name+'.png')
for(const name of ['indirect','crest','gauge','score','button','angle','eight','reds','choice0','choice1','spinrim','strike'])
  picture(name,'app/assets/'+name+'.png')

const data=packNative(entries,layouts)
if(process.env.CHECK_PACK){
  const raw=[]
  for(const [name,buf] of entries){
    const header=Buffer.alloc(32)
    header.write(name)
    header.writeUInt32LE(buf.length,28)
    raw.push(header,buf)
  }
  fs.writeFileSync(out+'/unpacked.bin',Buffer.concat(raw))
  fs.writeFileSync(out+'/originals.bin',Buffer.concat(originalImages))
}
fs.writeFileSync(out+'/ember.pak',data)
fs.writeFileSync(out+'/assets.rc',
  '1 ICON "app/assets/pool.ico"\n20 RCDATA "work/native/ember.pak"\n')
fs.writeFileSync(out+'/catalog.h',
  '#define SHELL_COUNT '+room.shell.length+'\n#define GLASS_COUNT '+room.glass.length+'\n')
console.log(entries.size+' entries, '+data.length+' bytes')
