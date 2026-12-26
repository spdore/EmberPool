import { frameSource, quadSource } from './gpu.mjs'
export function spriteVertex(glow){
  return frameSource+quadSource+`
    layout(location=0)in vec4 origin;
    layout(location=1)in vec4 tint;
    out vec2 zone;
    flat out vec4 intensity;
    void main(){
      zone=corners[gl_VertexID];
      intensity=tint;
      ${glow?`
        vec3 p=viewSpace(origin.xyz);
        p.xy+=.5*zone*origin.w;
        gl_Position=clip(p);`:`
        vec2 p=origin.xz+.5*zone*vec2(origin.w,tint.x);
        gl_Position=project(vec3(p.x,origin.y,p.y));`}
    }
  `
}
export const haloShader=`
  in vec2 zone;
  flat in vec4 intensity;
  out vec4 pixel;
  void main(){
    float r=length(zone);
    float v=max(0.,1.-r);
    float alpha=v*v*(.105+.895/(1.+r*10.));
    pixel=vec4(intensity.rgb,intensity.w*alpha);
  }
`
export const shadowShader=`
  in vec2 zone;
  flat in vec4 intensity;
  out vec4 pixel;
  void main(){
    float r=dot(zone,zone);
    float a=(1.-smoothstep(.035,.61,r))*.75+.2*(1.-smoothstep(.0,1.,r));
    pixel=vec4(.005,.002,0.,a*intensity.y);
  }
`
