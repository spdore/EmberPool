import { frameSource,quadSource,sprites } from './gpu.mjs'
import { guides } from '../guides.mjs'

export const pathVertex=frameSource+quadSource+`
layout(location=0)in vec4 ends;
layout(location=1)in vec4 spec;
flat out vec4 ink;
flat out float disc;
out vec2 zone;
void main(){
  zone=corners[gl_VertexID];
  vec2 delta=ends.zw-ends.xy;
  vec2 p;
  disc=spec.y;
  if(disc<0.)p=ends.xy+abs(spec.y)*vec2(zone.x,zone.y*.5+.5);
  else {
    vec2 n=normalize(vec2(-delta.y,delta.x));
    p=mix(ends.xy,ends.zw,.5+.5*zone.x)+n*(.5*spec.y*zone.y);
  }
  vec3 color=spec.w<.5?vec3(1.,.925,.71):spec.w<1.5?vec3(1.,.635,.169):
    spec.w<2.5?vec3(.14,.86,.74):vec3(1.,.16,.095);
  ink=vec4(color,spec.z);
  gl_Position=project(vec3(p.x,spec.x,p.y));
}`
export const pathShader=`
flat in vec4 ink;
flat in float disc;
in vec2 zone;
out vec4 pixel;
void main(){
  vec2 p=vec2(zone.x,zone.y*.5+.5);
  if(disc<0. && dot(p,p)>1.)discard;
  pixel=ink;
}`

export function pathBuffer(gl) {
  const main=sprites(gl,[]), top=sprites(gl,[])
  let previous=null,position,worker,pending=false,newest,seq=0
  function upload(batch,values){
    batch.values=values
    batch.instances=values.length/8
    if(!values.length)return
    gl.bindBuffer(gl.ARRAY_BUFFER,batch.buffer)
    gl.bufferData(gl.ARRAY_BUFFER,values instanceof Float32Array?values:new Float32Array(values),gl.DYNAMIC_DRAW)
  }
  function request(){
    if(pending || !newest)return
    if(!worker) {
      worker=new Worker('opponent.js')
      worker.onmessage=({data})=>{
        if(data.id===seq)upload(top,data.lines)
        pending=false
        request()
      }
      worker.onerror=()=>{
        worker.terminate()
        worker=null
        pending=false
      }
    }
    worker.postMessage(newest)
    pending=true
    newest=null
  }
  function update(g,s){
    const hand=s.phase==='hand'?g.hand:''
    const predict=s.paths && !g.multiplayer && !hand
    const args=[s.aim,s.power,s.side,s.high,s.elev,s.skill||0]
    const key=[g.cue.x,g.cue.z,g.turn,g.chalk,hand,!!predict,s.guide,...args]
    if(position===g && previous && key.every((v,i)=>v===previous[i]))return
    position=g
    previous=key
    seq++
    newest=null
    const paths=guides(g,s.aim,hand,s)
    upload(main,paths.main)
    upload(top,paths.top)
    if(predict && typeof Worker!=='undefined') {
      newest={id:seq,position:g.fork(),args}
      request()
    }
  }
  function reset(){
    seq++
    newest=null
    previous=null
    position=null
  }
  function dispose(){
    worker?.terminate()
    if(gl.isContextLost())return
    main.dispose()
    top.dispose()
  }
  return {main,top,update,reset,dispose}
}
