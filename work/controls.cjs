// Bake the game's own vector controls into the free space in the Win32
// atlas. No SVG parser, DOM, external font file or separate image at runtime.
module.exports = async function controls() {
  const surface = document.createElement('canvas')
  surface.width = 656
  surface.height = 676
  const ctx = surface.getContext('2d')
  const icons = ['gear','cam','resetCam','chalk']
  for (const [i,name] of icons.entries()) {
    const svg = document.querySelector('#'+name+' svg').cloneNode(true)
    svg.setAttribute('width','120')
    svg.setAttribute('height','120')
    svg.setAttribute('fill','none')
    svg.setAttribute('color','#ffedbd')
    svg.setAttribute('stroke','currentColor')
    svg.setAttribute('stroke-width',name==='chalk'?'1.4':'1.55')
    svg.setAttribute('stroke-linecap','round')
    svg.setAttribute('stroke-linejoin','round')
    const image = new Image()
    image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg))
    await image.decode()
    ctx.drawImage(image,4+128*i,4,120,120)
  }
  const gradient=(g,stops)=>{
    for(const [at,color] of stops)g.addColorStop(at,color)
    return g
  }
  const fill=(g,x,y,w,h)=>{ctx.fillStyle=g;ctx.fillRect(x,y,w,h)}
  // The star is the background and four-point emblem of .choice .star.
  ctx.save()
  ctx.translate(576,64)
  ctx.fillStyle=gradient(ctx.createRadialGradient(-17,-28,0,-17,-28,92),[[0,'#ec9355'],[.41,'#833115'],[.8,'#330e07']])
  ctx.strokeStyle='#f0ca75'
  ctx.lineWidth=3
  ctx.beginPath()
  ctx.arc(0,0,58,0,Math.PI*2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle='#ffe8a4'
  ctx.fill(new Path2D('M0 -26Q5 -5 24 0Q5 5 0 26Q-5 5 -24 0Q-5 -5 0 -26'))
  ctx.restore()
  // .veil is a single translucent sprite for the moving lobby background.
  ctx.save()
  ctx.translate(4,136)
  fill(gradient(ctx.createLinearGradient(0,360,0,0),[[0,'#060704a8'],[.37,'#06070400']]),0,0,640,360)
  fill(gradient(ctx.createLinearGradient(0,0,640,0),[[0,'#040f0ef2'],[.29,'#081510bb'],[.58,'#08151000']]),0,0,640,360)
  ctx.scale(640,360)
  fill(gradient(ctx.createRadialGradient(.66,.5,0,.66,.5,.933),[[.28,'#0000'],[.58,'#0003'],[1,'#090602b8']]),0,0,1,1)
  ctx.restore()
  fill(gradient(ctx.createLinearGradient(4,0,544,0),[[0,'#a0642b'],[.47,'#ffd672'],[.74,'#f9a035'],[.95,'#df4714']]),4,504,540,26)
  fill(gradient(ctx.createLinearGradient(0,504,0,530),[[0,'#fff7c4a8'],[.46,'#fff7c400'],[1,'#220c0182']]),4,504,540,26)
  // The brass rim and glass inset stay fixed when the ruler scrolls.
  ctx.save()
  ctx.translate(4,544)
  ctx.scale(2,2)
  ctx.fillStyle=gradient(ctx.createLinearGradient(0,0,0,52),[[0,'#a97737'],[.07,'#ffeca7'],[.14,'#48301c'],[.18,'#132622'],[.80,'#061614'],[.91,'#8f642d'],[.96,'#f5d389'],[1,'#32210d']])
  ctx.beginPath()
  ctx.roundRect(0,0,244,52,26)
  ctx.fill()
  fill('#c89a55',56,7,132,38)
  fill(gradient(ctx.createLinearGradient(0,7,0,45),[[0,'#050d0a'],[.45,'#374c3f'],[.7,'#0c201b'],[1,'#040c0a']]),58,7,128,38)
  ctx.restore()
  ctx.save()
  ctx.translate(504,544)
  ctx.scale(2,2)
  ctx.fillStyle='#fca54a'
  ctx.fill(new Path2D('M0 0 H13 L7.25 10 V28 L13 38 H0 L5.75 28 V10Z'))
  ctx.restore()
  ctx.save()
  ctx.translate(600,602)
  ctx.fillStyle=gradient(ctx.createRadialGradient(0,0,0,0,0,44),[[0,'#ffe7a9'],[1,'#c38333']])
  ctx.beginPath()
  ctx.arc(0,0,44,0,Math.PI*2)
  ctx.fill()
  ctx.restore()
  return surface.toDataURL()
}
