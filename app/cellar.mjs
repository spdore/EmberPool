// House labels for the cylindrical UVs in lounge.py.
export function cellarPrint(c, w, h) {
  const designs = [
    ['#efe2be', '#753126', '#c58b3f'],
    ['#213c35', '#f7e5b1', '#c09049'],
    ['#71422c', '#fff7d7', '#cf9f4e'],
    ['#e3c28a', '#1b2927', '#a36839'],
    ['#322022', '#e2bf79', '#f1d59d'],
    ['#e5dfcb', '#243951', '#ce9147'],
    ['#173342', '#e9d29b', '#b88949'],
    ['#efe9d7', '#9b2926', '#96733b'],
  ]
  for (let k = 0; k < 16; k++) {
    c.save()
    const colors = designs[k % designs.length]
    c.translate(((k % 4) * w) / 4, (Math.floor(k / 4) * h) / 4)
    c.scale(w / 1024, h / 1024)
    c.fillStyle = colors[0]
    c.fillRect(0, 0, 256, 256)
    c.fillStyle = colors[1]
    c.fillRect(0, 4, 256, 10)
    c.fillRect(0, 242, 256, 10)
    c.lineWidth = 3
    c.strokeStyle = colors[2]
    c.strokeRect(17, 23, 222, 210)
    c.lineWidth = 1.2
    c.strokeRect(22, 28, 212, 200)
    c.beginPath()
    for (let j = 0; j < 36; j++) {
      const radius = j % 2 ? 29 : 36
      const a = (j * Math.PI) / 18
      c[j ? 'lineTo' : 'moveTo'](128 + Math.cos(a) * radius, 75 + Math.sin(a) * radius)
    }
    c.closePath()
    c.fillStyle = colors[2]
    c.fill()
    c.beginPath()
    c.arc(128, 75, 23, 0, Math.PI * 2)
    c.fillStyle = colors[1]
    c.fill()
    c.textAlign = 'center'
    c.fillStyle = colors[0]
    c.font = 'italic bold 34px Georgia'
    c.fillText('E', 127, 88)
    c.font = (k % 3 ? 'italic ' : '') + 'bold 44px Georgia'
    c.fillStyle = colors[1]
    c.fillText(['Ember', 'No. 8', 'Oak', 'Cask'][k % 4], 128, 155)
    c.fillStyle = colors[2]
    c.fillRect(57, 171, 142, 3)
    c.fillStyle = colors[1]
    c.font = 'bold 25px Georgia'
    c.fillText('19 ' + (48 + k * 3), 128, 208)
    c.restore()
  }
}

export const bottleShader=`
out vec4 pixel;
in vec3 tint, cap, N, V;
      in vec4 wrap;
      in float warm;
      flat in float footprintScale;
      uniform sampler2D labels;
      float stripe(float d,float k){return exp2(-k*d*d);}
      void main(){
        vec3 n=normalize(N),v=normalize(V);
        float front=max(0.,n.z), facing=clamp(dot(n,v),0.,1.);
        float h=wrap.y;
        vec2 paper=vec2(.5+(.5-wrap.x)*2.49333,(.463-h)/.295);
        vec2 width=max(fwidth(paper),vec2(.0001));
        vec2 border=clamp(.5+(.5-abs(paper-.5))/width,0.,1.);
        vec2 coord=(wrap.zw+.016+clamp(paper,0.,1.)*.968)*.25;
        vec2 dx=dFdx(paper)*(.242*footprintScale),dy=dFdy(paper)*(.242*footprintScale);
        float foot=stripe(h-.061,620.);
        vec3 lamp=vec3(1.,.57,.225);
        float shade=(.24+.62*front+.14*facing);
        vec3 fill=vec3(.16,.142,.128)+warm*lamp*(.33+.29*max(n.y,0.));
        vec3 color=tint*(fill+vec3(.128,.062,.024)+lamp*foot*.73)*shade;
        // The pendant lamps move in the curved highlights with the camera.
        float d=n.x-.34*v.x;
        float shine=.44*stripe(d+.49,1250.)+.3*stripe(d-.73,570.);
        shine+=.12*stripe(d-.42,95.)*max(0.,n.y);
        float fresnel=1.-facing;
        color+=vec3(1.,.84,.60)*(shine*front+.075*fresnel*fresnel);
        float hw=max(fwidth(h),.001);
        float rings=clamp(.5+(.004-min(abs(h-.87),abs(h-.961)))/hw,0.,1.);
        vec3 seal=cap*(fill+.21)*shade+vec3(1.,.8,.43)*shine;
        color=mix(color,seal,smoothstep(.886-hw*.5,.886+hw*.5,h));
        color=mix(color,vec3(.85,.45,.12)*(.6+shine),rings);
        if(border.x*border.y>0.) {
          vec3 ink=textureGrad(labels,coord,dx,dy).rgb;
          // A bad anisotropic tap at a label edge would contaminate every
          // coarser reflection mip. Retry just that texel with a finite LOD.
          if(any(isnan(ink))){
            float footprint=max(dot(dx,dx),dot(dy,dy));
            float size=float(textureSize(labels,0).x);
            ink=textureLod(labels,coord,.5*log2(max(1.,footprint*size*size))).rgb;
          }
          vec3 label=ink*(fill+vec3(.104,.078,.056))*shade;
          color=mix(color,label,border.x*border.y);
        }
        pixel=vec4(color,1.);
    }
`
