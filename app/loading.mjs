// The web build preloads the smaller light map and the browser transfers
// ownership of the input and output buffers. The desktop PNG path needs
// neither fetch nor a worker.
async function unpackImage(stream,css=false,started){
  const worker=new Worker(stream.worker)
  let timer
  const abort=new AbortController()
  try{
    return await new Promise((resolve,reject)=>{
      worker.onmessage=({data})=>{
        if(data===true)started?.()
        else if(data)resolve(data)
        else reject(Error('Unpack'))
      }
      worker.onerror=e=>{e.preventDefault();reject(Error('Worker'))}
      worker.onmessageerror=reject
      fetch(stream.url,{signal:abort.signal}).then(r=>{
        if(!r.ok)throw Error('Light')
        return r.arrayBuffer()
      }).then(source=>{
        timer=setTimeout(()=>reject(Error('Decode timeout')),8000)
        worker.postMessage({source,css},[source])
      }).catch(reject)
    })
  }finally{clearTimeout(timer);abort.abort();worker.terminate()}
}
let crestReady
async function prepareCrest(file){
  let url='/assets/crest.png?v='+file.version
  try{
    const blob=await unpackImage(file.stream,true)
    url=URL.createObjectURL(blob)
  }catch{ /* Use the source image if the browser lacks worker support. */ }
  const image=new Image()
  image.src=url
  await image.decode()
  document.documentElement.style.setProperty('--crest','url("'+url+'")')
}
export async function lightBake(started) {
  const status=document.querySelector('#loadStatus')
  const name='indirect.png'
  const file=typeof ASSET_MANIFEST==='undefined'?null:ASSET_MANIFEST[name]
  const crest=typeof ASSET_MANIFEST==='undefined'?null:ASSET_MANIFEST['crest.png']
  if(crest?.stream)crestReady??=prepareCrest(crest).catch(()=>{
    document.documentElement.style.setProperty('--crest','url("/assets/crest.png?v='+crest.version+'")')
  })
  const url=new URL('assets/'+name,location.href)
  if(file)url.searchParams.set('v',file.version)
  let image
  function update(fraction,label) {
    if(!status)return
    status.querySelector('progress').value=fraction
    status.querySelector('output').textContent=Math.floor(100*fraction)+'%'
    status.querySelector('strong').textContent=label
    status.querySelector('small').textContent='场景光照 '+((file?.stream?.size||file?.size||0)/1e6).toFixed(2)+' MB · 模型和材质在本机生成'
  }
  update(.1,'读取球房光照')
  if(file?.stream){
    try {
      const {width,height,data}=await unpackImage(file.stream,false,started)
      image=new ImageData(data,width,height)
    }
    catch { /* A blocked worker or an old static host can use the PNG. */ }
  }
  if(!image){
    started?.()
    image=new Image()
    image.src=url.href
    try {
      await image.decode()
    }catch{
      throw Error('无法读取球房光照，请刷新重试')
    }
  }
  update(.45,'生成材质和球桌')
  return {image,update,crestReady}
}
