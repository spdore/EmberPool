import { vectorSkin } from './skin.mjs'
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
const manifest = Object.fromEntries(
  webAssets.map((name) => {
    const path = '../app/assets/' + name
    return [name, { size: statSync(path).size, version: version(path) }]
  }),
)
mkdirSync('dist/public', { recursive: true })
for (const [entry, outfile] of [
  ['main', 'bundle'],
  ['opponent', 'opponent'],
]) {
  await build({
    absWorkingDir: import.meta.dirname,
    entryPoints: ['../app/' + entry + '.mjs'],
    define: {
      IMPACTS: readFileSync('impacts.json', 'utf8'),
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
  vectorSkin(read('../app/style.css') + '\n' + read('web.css')),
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
    .replace('<title>', '<link rel="icon" href="/assets/pool.ico"><title>'),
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
mkdirSync('dist/public/assets', { recursive: true })
for (const name of webAssets) cpSync('../app/assets/' + name, 'dist/public/assets/' + name)
cpSync('node_modules/ws/LICENSE', 'dist/WS-LICENSE')
cpSync('compose.yml', 'dist/compose.yml')
