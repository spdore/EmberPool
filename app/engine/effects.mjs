import {frameSource,quadSource} from './gpu.mjs'
export const bloomVertex=frameSource+quadSource+`
uniform vec4 fx;
out vec2 point;
flat out vec2 phase;
void main(){
  point=corners[gl_VertexID];
  float progress=fx.w;
  phase=vec2(fx.z,progress);
  float size=progress<0.?bed.z*1.85:fx.z==1.?.38:fx.z==3.?.26:.185;
  vec2 p=fx.xy+point*size;
  gl_Position=project(vec3(p.x,.0011,p.y));
}`
export const bloomShader=`
in vec2 point;
flat in vec2 phase;
out vec4 pixel;
void main(){
  float r=length(point),t=phase.y;
  vec3 color=phase.x==1.?vec3(1.,.39,.052):phase.x==2.?vec3(.22,.57,1.):phase.x==3.?vec3(.115,.98,.71):vec3(1.,.215,.19);
  float a=atan(point.y,point.x);
  float cut=.71+.29*cos(8.*a+6.*t);
  float radius=t<0.?.76:phase.x==3.?1.-t:.18+.73*(1.-(1.-t)*(1.-t));
  float d=abs(r-radius);
  float energy=exp(-78.*d)+.21*exp(-19.*d);
  float glow=t<0.?.68:(1.-t)*(1.-t);
  float dust=t<0.?0.:.31*max(0.,cos(16.*a-t*3.))*exp(-13.*d);
  pixel=vec4(color,(energy*cut+dust)*glow*(1.-smoothstep(.89,1.,r)));
}`

export function effect(g,s){
  if(!g.arcade)return
  if(s.phase==='aim'&&s.skill)return [g.cue.x,g.cue.z,s.skill,-1-.4*s.time]
  const shot=g.shot,p=shot?.pulse
  if(!p || s.phase!=='roll')return
  const t=(shot.time-p.time)/(shot.skill===3?1.8:.68)
  if(t>=1)return
  const b=g.b[p.id]
  if(shot.skill===3 && !b.off)return [b.x,b.z,3,t]
  return shot.skill===3?null:[p.x,p.z,shot.skill,t]
}
