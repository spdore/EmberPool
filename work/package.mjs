import fs from 'node:fs'
import path from 'node:path'
import { createPackage } from '@electron/asar'
import { rcedit } from 'rcedit'
const out = path.resolve('release/余烬台球')
const { version } = JSON.parse(fs.readFileSync('app/package.json', 'utf8'))
if (version !== JSON.parse(fs.readFileSync('package.json', 'utf8')).version)
  throw new Error('Package version mismatch')
const runtime = path.resolve('node_modules/electron/dist')
fs.mkdirSync(path.join(out, 'resources'), { recursive: true })
const files = []
for (const f of fs.readdirSync(runtime, { recursive: true })) {
  const p = path.join(runtime, f)
  if (
    !fs.statSync(p).isFile() ||
    f === 'version' ||
    f.startsWith('resources\\') ||
    (f.startsWith('locales') && !/zh-CN|en-US|zh-TW/.test(f))
  )
    continue
  const dest = f === 'electron.exe' ? '余烬台球.exe' : f
  fs.mkdirSync(path.dirname(path.join(out, dest)), { recursive: true })
  fs.copyFileSync(p, path.join(out, dest))
  files.push(dest)
}
const exe = path.join(out, '余烬台球.exe')
await rcedit(exe, {
  icon: path.resolve('app/assets/pool.ico'),
  'file-version': version,
  'product-version': version,
  'version-string': {
    ProductName: '余烬台球',
    FileDescription: '余烬台球 · Ember Billiards',
    OriginalFilename: '余烬台球.exe',
    InternalName: 'EmberPool',
    CompanyName: 'Ember',
    LegalCopyright: 'Ember Pool 2026',
  },
})
const included = [
  'index.html',
  'bundle.js',
  'opponent.js',
  'desktop.cjs',
  'preload.cjs',
  'style.css',
  'package.json',
  'assets',
]
const stage = path.resolve('work/stage')
fs.mkdirSync(stage, { recursive: true })
const filesToPack = included.flatMap((f) =>
  f === 'assets'
    ? fs
        .readdirSync('app/assets')
        .filter((name) => /\.(glb|png|ico|jpg)$/i.test(name))
        .map((name) => path.join('assets', name))
    : [f],
)
for (const f of filesToPack) {
  fs.mkdirSync(path.dirname(path.join(stage, f)), { recursive: true })
  fs.copyFileSync(path.join('app', f), path.join(stage, f))
}
for (const f of fs.readdirSync(stage, { recursive: true })) {
  if (fs.statSync(path.join(stage, f)).isFile() && !filesToPack.includes(f))
    throw new Error('Unexpected staged file: ' + f)
}
await createPackage(stage, path.join(out, 'resources/app.asar'))
// Keep the original attribution without installing the old renderer.
fs.copyFileSync('work/LICENSE.three.txt', path.join(out, 'LICENSE.three.txt'))
files.push('resources\\app.asar', 'LICENSE.three.txt')
for (const f of fs.readdirSync(out, { recursive: true })) {
  if (fs.statSync(path.join(out, f)).isFile() && !files.includes(f))
    throw new Error('Unexpected release file: ' + f)
}
fs.writeFileSync(
  'work/unfiles.nsh',
  '\ufeff' + files.map((f) => 'Delete "$INSTDIR\\' + f + '"').join('\r\n'),
)
console.log(exe)
