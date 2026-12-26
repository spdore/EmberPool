// The light bake is the only external image needed by the 3D scene.
export async function lightBake() {
  const status=document.querySelector('#loadStatus')
  const name='indirect.png'
  const file=typeof ASSET_MANIFEST==='undefined'?null:ASSET_MANIFEST[name]
  const url=new URL('assets/'+name,location.href)
  if(file)url.searchParams.set('v',file.version)
  const image=new Image()
  function update(fraction,label) {
    if(!status)return
    status.querySelector('progress').value=fraction
    status.querySelector('output').textContent=Math.floor(100*fraction)+'%'
    status.querySelector('strong').textContent=label
    status.querySelector('small').textContent='场景光照 '+(file.size/1e6).toFixed(2)+' MB · 模型和材质在本机生成'
  }
  update(.1,'读取球房光照')
  image.src=url.href
  try {
    await image.decode()
  }catch{
    throw Error('无法读取球房光照，请刷新重试')
  }
  update(.45,'生成材质和球桌')
  return {image,update}
}
