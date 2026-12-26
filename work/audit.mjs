import * as asar from '@electron/asar'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve('release/余烬台球')
const archive = path.join(root, 'resources/app.asar')
const sources = [
  'desktop.cjs',
  'preload.cjs',
  'index.html',
  'style.css',
  'package.json',
  'bundle.js',
  'opponent.js',
]
const expected = [
  ...sources,
  ...fs.readdirSync('app/assets').map((f) => path.join('assets', f)),
].sort()
const actual = asar
  .listPackage(archive)
  .map((f) => path.normalize(f.slice(1)))
  .filter((f) => f !== 'assets')
  .sort()
assert.deepEqual(actual, expected)
for (const name of actual) {
  const data = asar.extractFile(archive, name)
  assert(data.equals(fs.readFileSync(path.join('app', name))), name)
  if (sources.includes(name))
    assert.doesNotMatch(
      data.toString(),
      /three-mesh-bvh|pathEngine|pathTracer|glossyReflection|traceResin|roomRay|KeyP\b|路径追踪|光线追踪/i,
    )
}
const version = JSON.parse(asar.extractFile(archive, 'package.json')).version
assert.equal(version, JSON.parse(fs.readFileSync('package.json')).version)
assert(!fs.existsSync(path.join(root, 'LICENSE.three-mesh-bvh.txt')))
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
console.log(
  JSON.stringify(
    {
      version,
      files: actual.length,
      assets: actual.length - sources.length,
      appSHA256: hash(archive),
      installerSHA256: hash('release/余烬台球安装包.exe'),
    },
    null,
    2,
  ),
)
