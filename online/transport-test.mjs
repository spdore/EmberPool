// Run the production static server on loopback, including content
// negotiation, validation, fallback and the exact initial transfer budget.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync,mkdirSync,writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { brotliDecompressSync,gunzipSync } from 'node:zlib'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import { join } from 'node:path'
import { tabIcons } from './transport.mjs'
const root=import.meta.dirname,dist=join(root,'dist')
const host='127.0.0.1',port=18894
const child=spawn(process.execPath,['server.cjs'],{cwd:dist,env:{...process.env,PORT:port,HOST:host},windowsHide:true})
const query=(name,compression,etag)=>new Promise((resolve,reject)=>{
  const headers={'Accept-Encoding':compression}
  if(etag)headers['If-None-Match']=etag
  get({host,port,path:'/'+name,headers,timeout:5000},res=>{
    const body=[]
    res.on('data',b=>body.push(b))
    res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(body)}))
    res.on('error',reject)
  }).on('error',reject).on('timeout',function(){this.destroy(new Error('loopback timeout'))})
})
try{
  for(let i=0;i<100;i++){
    if(child.exitCode!==null)throw Error('Loopback server exited')
    try{await query('','identity');break}
    catch(err){if(i===99)throw err;await delay(40)}
  }
  const initial=['index.html','style.css','bundle.js','picture.js','light.bin','crest.bin']
  const result={initial:0,withSound:0,sizes:{}}
  for(const file of [...initial,'opponent.js','impacts.bin','assets/indirect.png','assets/crest.png','assets/pool.ico']){
    const source=readFileSync(join(dist,'public',file))
    const coded=/\.(js|css|html|bin|ico)$/.test(file)
    const plain=await query(file,'identity')
    assert.equal(plain.status,200)
    assert.ok(source.equals(plain.body))
    const sizes={bytes:source.length}
    for(const [accept,expect] of [['gzip, br','br'],['br;q=0, gzip;q=.8','gzip'],['br;q=0,gzip;q=0','identity']]){
      const r=await query(file,accept)
      const coding=r.headers['content-encoding']||'identity'
      assert.equal(coding,coded?expect:'identity')
      assert.equal(+r.headers['content-length'],r.body.length)
      assert.equal(r.status,200)
      if(coded)assert.equal(r.headers.vary,'Accept-Encoding')
      const unpacked=coding==='br'?brotliDecompressSync(r.body):coding==='gzip'?gunzipSync(r.body):r.body
      assert.ok(source.equals(unpacked))
      assert.equal((await query(file,accept,r.headers.etag)).status,304)
      if(coding!=='identity')assert.equal((await query(file,accept,plain.headers.etag)).status,200)
      sizes[expect]=r.body.length
    }
    result.sizes[file]=sizes
    if(initial.includes(file))result.initial+=sizes.br
  }
  const html=readFileSync(join(dist,'public/index.html'),'utf8')
  const icons=tabIcons(readFileSync(join(root,'../app/assets/pool.ico')))
  result.icons={}
  for(const {size,bytes} of icons){
    const file='assets/pool-'+size+'.png'
    assert(html.includes('sizes="'+size+'" href="/'+file+'?v='))
    const png=await query(file,'br')
    assert.equal(png.headers['content-type'],'image/png')
    assert(png.body.equals(bytes))
    result.icons[size]=bytes.length
  }
  assert(!html.includes('/assets/pool.ico'))
  // The desktop Chrome trace requested the 32px member of the icon set.
  result.withIcon=result.initial+result.icons['32x32']
  result.withLargestIcon=result.initial+Math.max(...Object.values(result.icons))
  result.withSound=result.withIcon+result.sizes['impacts.bin'].br
  assert.equal((await query('bundle.js.br','br')).status,404)
  assert.ok(result.withLargestIcon<820_000)
  console.table(result.sizes)
  console.log('Cold menu payload',result.initial,'bytes, with 32px icon',result.withIcon,'with icon and PCM effects',result.withSound)
  mkdirSync(join(root,'../work/reports'),{recursive:true})
  writeFileSync(join(root,'../work/reports/transport.json'),JSON.stringify(result,null,2))
}finally{
  if(child.exitCode===null){child.kill();await once(child,'close')}
}
