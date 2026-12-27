import { vectorSkin } from './skin.mjs'
import { precompress, storeImpacts, tabIcons } from './transport.mjs'
import { packedImage } from '../work/archived-png.mjs'
import { textureFile } from '../work/raster-cache.mjs'
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { statSync, mkdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs'
process.chdir(import.meta.dirname)
const version = (path) => createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 16)
// Everything else is generated locally or drawn by the vector skin.
const webAssets = ['indirect.png', 'crest.png', 'pool.ico']
// Optional deployment origin, never embedded by default.
const selected = process.env.ORIGIN ? new URL(process.env.ORIGIN) : null
if (selected && (!['https:', 'http:'].includes(selected.protocol) || selected.username || selected.password))
  throw new Error('ORIGIN must be an HTTP(S) origin without credentials')
const socket = selected ? (selected.protocol === 'https:' ? 'wss://' : 'ws://') + selected.host : 'ws://127.0.0.1:* ws://localhost:*'
mkdirSync('dist/public/assets',{recursive:true})
const manifest = Object.fromEntries(
  webAssets.map((name) => {
    const source = '../app/assets/' + name, path='dist/public/assets/'+name
    if(name.endsWith('.png'))writeFileSync(path, packedImage(source,'../work/native/png-cache'))
    else cpSync(source,path)
    return [name, { size: statSync(path).size, version: version(path) }]
  }),
)
const extras=[]
const icons=tabIcons(readFileSync('../app/assets/pool.ico')).reverse().map(({size,bytes})=>{
  const file='/assets/pool-'+size+'.png'
  writeFileSync('dist/public'+file,bytes)
  return '<link rel="icon" type="image/png" sizes="'+size+'" href="'+file+'?v='+version('dist/public'+file)+'">'
}).join('')
let preload='',crest='url(assets/crest.png?v='+manifest['crest.png'].version+')'
for(const [name,out] of [['indirect.png','light.bin'],['crest.png','crest.bin']]){
  const file=manifest[name]
  const packed=textureFile('../app/assets/'+name,'../work/native/png-cache')
  if(packed.toString('ascii',0,4)!=='EPX1'){
    preload+='<link rel="preload" as="image" href="/assets/'+name+'?v='+file.version+'">'
    continue
  }
  const target='dist/public/'+out,worker='dist/public/picture.js'
  writeFileSync(target,packed)
  if(!extras.length){
    await build({
      absWorkingDir:import.meta.dirname,
      entryPoints:['../app/picture-worker.mjs'],
      bundle:true,minify:true,outfile:worker,
    })
    extras.push('picture.js')
  }
  file.stream={url:'/'+out+'?v='+version(target),worker:'/picture.js?v='+version(worker),size:packed.length}
  preload+='<link rel="preload" as="fetch" crossorigin href="'+file.stream.url+'">'
  extras.push(out)
  if(name==='crest.png')crest='var(--crest, none)'
}
const bank='dist/public/impacts.bin'
storeImpacts('impacts.json',bank)
for (const [entry, outfile] of [
  ['main', 'bundle'],
  ['opponent', 'opponent'],
]) {
  await build({
    absWorkingDir: import.meta.dirname,
    entryPoints: ['../app/' + entry + '.mjs'],
    define: {
      IMPACTS: JSON.stringify('/impacts.bin?v='+version(bank)),
      ASSET_MANIFEST: JSON.stringify(manifest),
    },
    bundle: true,
    minify: true,
    outfile: 'dist/public/' + outfile + '.js',
  })
}
await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ['server.mjs'],
  platform: 'node',
  bundle: true,
  outfile: 'dist/server.cjs',
})
const read = (p) => readFileSync(p, 'utf8')
writeFileSync(
  'dist/public/style.css',
  vectorSkin(read('../app/style.css') + '\n' + read('web.css'))
    .replaceAll('url(assets/crest.png)',crest),
)
writeFileSync(
  'dist/public/index.html',
  read('../app/index.html')
    .replace(
      "connect-src 'self'",
      "connect-src 'self' " + socket,
    )
    .replace(
      '<div id="loading">◆</div>',
      `<div id="loading"><section id="loadStatus">
    <strong>正在启动余烬台球</strong><output></output>
    <progress aria-label="球房资源加载进度" max="1"></progress><small>正在检查资源…</small>
    </section></div>`,
    )
    .replace('<title>', preload+icons+'<title>'),
)
const html = 'dist/public/index.html'
writeFileSync(
  html,
  read(html).replace(
    /style\.css|bundle\.js/g,
    (name) => name + '?v=' + version('dist/public/' + name),
  ),
)
cpSync('music', 'dist/public/music', { recursive: true })
cpSync('node_modules/ws/LICENSE', 'dist/WS-LICENSE')
cpSync('compose.yml', 'dist/compose.yml')
precompress(['index.html','bundle.js','style.css','opponent.js','impacts.bin','assets/pool.ico',...extras].map(n=>'dist/public/'+n))
