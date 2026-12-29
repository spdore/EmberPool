import {chalkAction} from './chalk.mjs'
import {lightBake} from './loading.mjs'
import { createFrame,queueFrame } from './clarity.mjs'
import { program,link,geometry,pipe,sprites } from './engine/gpu.mjs'
import { shaderPairs } from './engine/shaders.mjs'
import { effect } from './engine/effects.mjs'
import { addBalls,ballData,linearColor } from './engine/balls.mjs'
import { buildCue,cuePose,cueOccluders } from './engine/cue.mjs'
import { buildTable } from './engine/table.mjs'
import { buildRoom } from './engine/room.mjs'
import { frustum } from './engine/bounds.mjs'
import { pathBuffer } from './engine/paths.mjs'
import { loadSurfaces,queueSurfaces,units } from './engine/surfaces.mjs'
import { projection,rig,writeCamera,pick,onTable,project } from './engine/camera.mjs'

const canvas=document.createElement('canvas')
document.body.prepend(canvas)
export const viewport={width:1,height:1}
const lens=rig(), transform=new Float32Array(16)
let gl,frame,gpu,active,room,deck,cue,tex,programs,game,ready=false,shotTransform
const decks=new Map()
const planes=new Float32Array(24)
let paths,rubTip,fx,cueMask
const green=[linearColor(0x0e605b),linearColor(0x217149)]

function uploadRoom(){
  const r=buildRoom(), upload=m=>geometry(gl,m)
  return {shell:r.shell.map(upload),glass:r.glass.map(upload),boards:upload(r.boards),
    paper:upload(r.paper),cellar:geometry(gl,r.cellar,1,'bottle'),halos:sprites(gl,r.halos),
    shades:sprites(gl,r.shadows),overhead:upload(r.overhead),bottles:r.bottles}
}
function uploadTable(t){
  if(!decks.has(t.sn)) {
    const {bed,rails,frame,signs,shades}=buildTable(t)
    const quarter=m=>geometry(gl,m,4,'solid')
    decks.set(t.sn,{bed:quarter(bed),rails:quarter(rails),
      frame:quarter(frame),signs:geometry(gl,signs),shades:sprites(gl,shades)})
  }
  return decks.get(t.sn)
}
function compile(){
  const list={}
  for(const [name,vertex,fragment] of shaderPairs())list[name]=program(gl,name,vertex,fragment)
  return list
}
function blend(additive=false) {
  gl.enable(gl.BLEND)
  gl.depthMask(false)
  gl.blendFunc(gl.SRC_ALPHA,additive?gl.ONE:gl.ONE_MINUS_SRC_ALPHA)
}
function stamp(name,batch) {
  gpu.quad(programs[name],batch.instances,batch.vao)
}
function roomPass(capture=false) {
  const {draw}=gpu,p=programs
  frustum(gpu.data,planes)
  room.boards.cull(planes)
  room.cellar.cull(planes)
  for(const group of room.shell)group.cull(planes)
  for(const group of room.glass)group.cull(planes)
  gl.enable(gl.CULL_FACE)
  if(capture)draw(p.fixture,room.overhead)
  gl.colorMask(false,false,false,false)
  for(const group of room.shell)draw(p.depth,group)
  gl.colorMask(true,true,true,true)
  // The depth-only furniture pass also occludes floorboards and bottles.
  // Shade only the samples still visible between the stools and shelves.
  draw(p.floor,room.boards)
  draw(p.cellar,room.cellar)
  gl.depthFunc(gl.EQUAL)
  gl.depthMask(false)
  for(const group of room.shell)draw(p.lounge,group)
  gl.depthFunc(gl.LESS)
  blend()
  draw(p.art,room.paper)
  if(!capture)draw(p.art,deck.signs)
  for(const group of room.glass)draw(p.glass,group)
  gl.disable(gl.CULL_FACE)
  stamp('shade',room.shades)
  blend(true)
  stamp('halo',room.halos)
}

// Validate both framebuffer formats before submitting the material passes.
// A synchronous framebuffer query after those draws would drain the GPU.
function reflectionTarget(){
  const size=1024
  const cube=gl.createTexture(), fbo=gl.createFramebuffer(), depth=gl.createRenderbuffer()
  const target=gl.TEXTURE_CUBE_MAP
  gl.activeTexture(gl.TEXTURE0+units.studio)
  gl.bindTexture(target,cube)
  gl.texStorage2D(target,11,frame.hdr?gl.RGBA16F:gl.RGBA8,size,size)
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  gl.bindTexture(target,null)
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
  gl.bindRenderbuffer(gl.RENDERBUFFER,depth)
  gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,size,size)
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth)
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_CUBE_MAP_POSITIVE_X,cube,0)
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('无法创建球房反射贴图')
  gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  return {size,cube,fbo,depth,target}
}
function captureLight({size,cube,fbo,depth,target}){
  gl.activeTexture(gl.TEXTURE0+units.studio)
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
  gl.viewport(0,0,size,size)
  gpu.data[35]=1
  const directions=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]
  for(const [i,front] of directions.entries()) {
    const up=front[1]?[0,0,front[1]]:[0,-1,0]
    writeCamera(gpu.data,projection([0,.065,0],front,up,1,1))
    if(i)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,cube,0)
    gl.clearColor(.007,.004,.002,1)
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    gpu.begin()
    roomPass(true)
  }
  gpu.data[35]=0
  gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  gl.deleteFramebuffer(fbo)
  gl.deleteRenderbuffer(depth)
  gl.bindTexture(target,cube)
  gl.generateMipmap(target)
  tex.maps.studio={texture:cube,width:size,height:size,bytes:size*size*(frame.hdr?8:4)*8}
  gl.activeTexture(gl.TEXTURE0)
  room.overhead.dispose()
  room.overhead=null
}

async function prepare() {
  // Give an already preloaded map a chance to start decoding before the
  // first driver query. Don't serialize GPU startup behind a slow network.
  let notify,timer
  const started=new Promise(resolve=>notify=resolve)
  const bake=lightBake(notify)
  try {
    await Promise.race([started,bake,new Promise(resolve=>timer=setTimeout(resolve,32))])
  }finally{clearTimeout(timer)}
  const pending=compile()
  gl.flush()
  const queued=queueFrame(gl)
  const surfaces=queueSurfaces(gl)
  gl.flush()
  gpu=pipe(gl)
  room=uploadRoom()
  paths=pathBuffer(gl)
  cue=geometry(gl,buildCue(),1,'solid')
  frame=createFrame(gl,viewport,queued)
  frame.resize()
  const probe=reflectionTarget()
  rubTip=chalkAction(gl,gpu)
  programs={}
  for(const [name,p] of Object.entries(pending))programs[name]=link(gl,p,units)
  shotTransform=gl.getUniformLocation(programs.cue,'transform')
  cueMask=gl.getUniformLocation(programs.cue,'occluders')
  fx=gl.getUniformLocation(programs.skill,'fx')
  const light=loadSurfaces(gl,surfaces)
  gl.flush()
  const {image,update,crestReady}=await bake
  tex=light(image)
  update(.88,'生成反射和球面')
  captureLight(probe)
  if(game)deck=uploadTable(game.t)
  if(crestReady)await crestReady
  // The window may have changed size while a remote map was in flight.
  frame.resize()
  update(1,'球房就绪')
  ready=true
}
export async function init() {
  gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,
    powerPreference:'high-performance',premultipliedAlpha:false})
  if(!gl)throw Error('请启用硬件加速，并使用支持 WebGL 2 的桌面浏览器')
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault()
    ready=false
    frame?.meter.stop()
    // Stop pending forecasts before a new context owns the canvas.
    // Old WebGL handles cannot be deleted after restoration.
    paths?.dispose()
    decks.clear()
    const status=document.querySelector('#loading')
    status.hidden=false
    status.textContent='显卡上下文已中断，正在恢复球房…'
  })
  canvas.addEventListener('webglcontextrestored',async()=>{
    const status=document.querySelector('#loading')
    try {
      await prepare()
      status.hidden=true
    }catch(e){
      status.textContent='画面恢复失败 · '+e.message
      console.error(e)
    }
  })
  await prepare()
}
export function rebuild(g) {
  game=g
  addBalls(g)
  paths.reset()
  if(ready)deck=uploadTable(g.t)
}
export function resize(){
  if(ready)frame.resize()
}
window.addEventListener('resize',resize)
export function render(g,s,delta){
  if(!ready)return false
  active=lens(g,s,delta,viewport.width/viewport.height)
  const {data,draw,quad}=gpu, {w,l,r,baulk,sn}=g.t
  writeCamera(data,active)
  data.set([w,l,r,baulk],20)
  data.set([g.b.length,+sn,0,0],32)
  data.set(green[+sn],36)
  ballData(g,delta,data)
  const occluders=cuePose(g,s,active,data,transform)?cueOccluders(data):-1
  const stick=occluders>=0
  const drawGuide=s.phase==='hand' || (s.phase==='aim' && (s.guide || s.paths))
  if(drawGuide)paths.update(g,s)
  else paths.reset()
  const pulse=effect(g,s)
  const chalking=s.phase==='aim' && s.time-s.chalkAt<1.18
  const moving=pulse||chalking?{pulse,chalk:chalking}:null
  const reused=frame.draw(data,deck,stick?transform:null,drawGuide?paths:null,moving,
    s.phase==='aim',s.phase==='menu'?0:delta*1000)
  gpu.begin(!frame.base.repeated)
  if(frame.base.repeated){
    frame.finish()
    return true
  }
  gl.disable(gl.CULL_FACE)
  const p=programs
  if(!reused){
    draw(p.rails,deck.rails)
    draw(p.bed,deck.bed)
    draw(p.frame,deck.frame)
    roomPass()
    blend()
    stamp('shade',deck.shades)
    // Opaque balls hide the shaft shadow. Save their exact depth so
    // EQUAL still applies the shadow only to uncovered felt samples.
    if(frame.base.bodies){
      frame.saveBare()
      gl.disable(gl.BLEND)
      gl.depthMask(true)
      quad(p.balls,g.b.length)
    }
    frame.save()
  }
  const damaged=frame.base.tracked
  if(data[25]!==4) {
    blend()
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(...frame.shade())
    gl.depthFunc(gl.EQUAL)
    draw(p.shaftShade,deck.bed)
    gl.depthFunc(gl.LESS)
    gl.disable(gl.SCISSOR_TEST)
  }
  if(!frame.base.bodies){
    gl.disable(gl.BLEND)
    gl.depthMask(true)
    quad(p.balls,g.b.length)
  }
  blend()
  // From high above the table the 0.15 mm shadow offset can round to
  // the same depth as the cloth. Keep those samples on the cloth.
  gl.depthFunc(gl.LEQUAL)
  quad(p.contact,g.b.length)
  gl.depthFunc(gl.LESS)
  if(pulse){
    blend(true)
    gpu.use(p.skill)
    gl.uniform4fv(fx,pulse)
    quad(p.skill,1)
    damaged?.effect(pulse)
    blend()
  }
  if(drawGuide) {
    stamp('paths',paths.main)
    damaged?.guides(paths.main)
  }
  if(stick){
    gl.enable(gl.CULL_FACE)
    gpu.use(p.cue)
    gl.uniform1i(cueMask,occluders)
    gl.uniformMatrix4fv(shotTransform,false,transform)
    draw(p.cue,cue)
    damaged?.shaft()
    gl.disable(gl.CULL_FACE)
  }
  if(drawGuide && paths.top.instances){
    gl.disable(gl.DEPTH_TEST)
    stamp('paths',paths.top)
    damaged?.guides(paths.top)
  }
  if(chalking && rubTip(s.time-s.chalkAt,viewport.width,viewport.height,frame.pixels,damaged)){
    frame.base.invalidateDepth()
  }
  frame.finish()
  return true
}
export const canRender=()=>ready && frame.ready()
export const frameMeter=()=>ready ? frame.meter : null
export function submitted(){frame.submit()}
export const world=(x,y,height=0)=>active?onTable(active,viewport,x,y,height):null
export const pickAim=(g,x,y)=>active?pick(active,viewport,g,x,y):null
