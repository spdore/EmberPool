import { stride } from './mesh.mjs'
import { packedGeometry } from './vertices.mjs'
import { attributes, recordSize } from './instances.mjs'
import { visibleSet } from './bounds.mjs'

export const frameFloats=4*(10+22*3)
export const frameSource=`
layout(std140) uniform Frame {
  vec4 eye, rightAxis, upAxis, front, lens;
  vec4 bed, tip, butt, state, theme;
  vec4 balls[22], dyes[22], spins[22];
};
vec3 viewSpace(vec3 p) {
  vec3 v=p-eye.xyz;
  return vec3(dot(v,rightAxis.xyz),dot(v,upAxis.xyz),dot(v,front.xyz));
}
vec4 clip(vec3 v) {
  float w=mix(v.z,1.,eye.w);
  return vec4(v.xy*lens.xy+vec2(rightAxis.w,upAxis.w)*w,v.z*lens.z+lens.w,w);
}
vec4 project(vec3 p){return clip(viewSpace(p));}
vec3 viewToWorld(vec3 p){return p.x*rightAxis.xyz+p.y*upAxis.xyz+p.z*front.xyz;}
vec3 towardsEye(vec3 p){return eye.w>.5?-front.xyz:normalize(eye.xyz-p);}
`

export const quadSource=`
const vec2 corners[4]=vec2[4](vec2(-1.,-1.),vec2(1.,-1.),vec2(-1.,1.),vec2(1.,1.));
`
export const fullScreen=`
out vec2 st;
void main(){
  st=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(st*2.-1.,0.,1.);
}`
const header='#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp samplerCube;\n'
export function program(gl,name,vertex,fragment) {
  const id=gl.createProgram()
  const stages=[]
  for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type)
    gl.shaderSource(shader,header+src)
    gl.compileShader(shader)
    gl.attachShader(id,shader)
    gl.deleteShader(shader)
    stages.push(shader)
  }
  gl.linkProgram(id)
  return {id,name,stages}
}
export function link(gl,p,samplers={}) {
  const {id,name,stages}=p
  if(!gl.getProgramParameter(id,gl.LINK_STATUS)){
    const msg=stages.map(s=>gl.getShaderInfoLog(s)).join(' ')+gl.getProgramInfoLog(id)
    throw Error(name+' 着色器编译失败 '+msg)
  }
  for(const s of stages)gl.detachShader(id,s)
  const block=gl.getUniformBlockIndex(id,'Frame')
  if(block!==gl.INVALID_INDEX)gl.uniformBlockBinding(id,block,0)
  gl.useProgram(id)
  for(const [sampler,unit] of Object.entries(samplers)){
    const location=gl.getUniformLocation(id,sampler)
    if(location!==null)gl.uniform1i(location,unit)
  }
  return id
}
function attribute(gl,location,n,type,normalized,stride,offset,divisor=0){
  gl.enableVertexAttribArray(location)
  gl.vertexAttribPointer(location,n,type,normalized,stride,offset)
  if(divisor)gl.vertexAttribDivisor(location,divisor)
}

function instanceBatch(gl,mesh,buffer,bottles) {
  const visible=visibleSet(mesh,bottles)
  const source=new Uint32Array(attributes(mesh.records).buffer)
  const packed=new Uint32Array(source.length)
  const rowWords=recordSize/4
  return function cull(planes){
    if(visible.update(planes) && visible.count){
      let dst=0
      for(let i=0;i<visible.count;i++){
        const start=visible.indices[i]*rowWords
        for(let j=start;j<start+rowWords;j++)packed[dst++]=source[j]
      }
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
      gl.bufferData(gl.ARRAY_BUFFER,packed,gl.DYNAMIC_DRAW,0,dst)
    }
    this.active=visible.count
  }
}

export function geometry(gl,mesh,instances=1,layout='full') {
  const source=mesh.finish()
  const bottles=layout==='bottle'
  const kind=mesh.records&&!bottles?'model':layout==='solid'?'solid':'full'
  const packed=source.count<=65535?packedGeometry(source,kind):source
  const {data,indices,count}=packed,pitch=packed.stride||stride
  const vao=gl.createVertexArray()
  const buffers=[]
  function upload(target,bytes){
    const b=gl.createBuffer()
    buffers.push(b)
    gl.bindBuffer(target,b)
    gl.bufferData(target,bytes,gl.STATIC_DRAW)
  }
  gl.bindVertexArray(vao)
  upload(gl.ARRAY_BUFFER,data)
  attribute(gl,0,3,gl.FLOAT,false,pitch,0)
  attribute(gl,1,3,gl.SHORT,true,pitch,12)
  if(pitch===36)attribute(gl,2,2,gl.FLOAT,false,pitch,20)
  if(pitch>=28){
    attribute(gl,3,4,gl.UNSIGNED_BYTE,true,pitch,pitch-8)
    attribute(gl,4,4,gl.UNSIGNED_BYTE,false,pitch,pitch-4)
  }
  let cull
  if(mesh.records){
    instances=mesh.records.length
    const buffer=gl.createBuffer()
    buffers.push(buffer)
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    cull=instanceBatch(gl,mesh,buffer,bottles)
    attribute(gl,5,4,gl.FLOAT,false,recordSize,0,1)
    attribute(gl,6,4,gl.FLOAT,false,recordSize,16,1)
    attribute(gl,7,4,gl.UNSIGNED_BYTE,true,recordSize,32,1)
    attribute(gl,8,4,gl.UNSIGNED_BYTE,false,recordSize,36,1)
  }
  upload(gl.ELEMENT_ARRAY_BUFFER,indices)
  gl.bindVertexArray(null)
  const type=indices.BYTES_PER_ELEMENT===2?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT
  return {vao,count,num:indices.length,type,instances,active:instances,cull,
    bytes:data.byteLength+indices.byteLength+(mesh.records?instances*recordSize:0),
    dispose(){
      for(const b of buffers)gl.deleteBuffer(b)
      gl.deleteVertexArray(vao)
    }}
}

export function sprites(gl,records) {
  const vao=gl.createVertexArray(), buffer=gl.createBuffer()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(records),gl.STATIC_DRAW)
  attribute(gl,0,4,gl.FLOAT,false,32,0,1)
  attribute(gl,1,4,gl.FLOAT,false,32,16,1)
  gl.bindVertexArray(null)
  return {vao,buffer,instances:records.length/8,bytes:records.length*4,dispose(){
    gl.deleteBuffer(buffer)
    gl.deleteVertexArray(vao)
  }}
}
export function pipe(gl){
  const memory=gl.createBuffer()
  gl.bindBufferBase(gl.UNIFORM_BUFFER,0,memory)
  gl.bufferData(gl.UNIFORM_BUFFER,frameFloats*4,gl.DYNAMIC_DRAW)
  const data=new Float32Array(frameFloats)
  const stats={calls:0,triangles:0,instances:0}
  let shader
  function begin(upload=true){
    shader=null
    stats.calls=stats.triangles=stats.instances=0
    if(!upload)return
    gl.bindBuffer(gl.UNIFORM_BUFFER,memory)
    gl.bufferSubData(gl.UNIFORM_BUFFER,0,data)
  }
  function use(p) {
    if(shader!==p)gl.useProgram(p)
    shader=p
  }
  function draw(p,group){
    if(!group.active)return
    use(p)
    gl.bindVertexArray(group.vao)
    gl.drawElementsInstanced(gl.TRIANGLES,group.num,group.type,0,group.active)
    stats.triangles+=group.num/3*group.active
    stats.instances+=group.active
    stats.calls++
  }
  function quad(p,instances,vao=null){
    if(!instances)return
    use(p)
    gl.bindVertexArray(vao)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,instances)
    stats.calls++
    stats.triangles+=2*instances
    stats.instances+=instances
  }
  return {data,stats,begin,use,draw,quad}
}
