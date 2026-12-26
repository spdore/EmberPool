import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameSize, filterTexture } from '../app/clarity.mjs'

test('frame size uses physical pixels even above 200 percent DPI', () => {
  for (const dpi of [1, 1.25, 1.5, 2, 2.5, 3]) {
    const { w, h, samples } = frameSize(1536, 864, dpi, 16384)
    assert.equal(w, 1536 * dpi)
    assert.equal(h, 864 * dpi)
    assert.equal(samples, 2)
  }
})
test('4K coverage is four samples per output pixel', () => {
  const { w, h, samples } = frameSize(3840, 2160, 1, 8192)
  assert.deepEqual([w * samples, h * samples], [7680, 4320])
})
test('one output pixel per physical pixel at fractional Windows scaling', () => {
  const { w, h, samples } = frameSize(1706.671875, 897.328125, 1.5, 16384)
  assert.deepEqual([w, h, w * samples, h * samples], [2560, 1346, 5120, 2692])
})
test('an oversized drawing target falls back to native pixels on either axis', () => {
  for (const [w, h] of [
    [4097, 2160],
    [1500, 5096],
  ]) {
    assert.deepEqual(frameSize(w, h, 1, 8192), { w, h, samples: 1 })
  }
})
test('trilinear filtering uses the full supported anisotropy', () => {
  for (const level of [1, 4, 8, 16]) {
    const recorded = []
    const gl={
      TEXTURE_MIN_FILTER: 1,TEXTURE_MAG_FILTER: 2,LINEAR: 3,LINEAR_MIPMAP_LINEAR: 4,
      texParameteri: (...args) => recorded.push(args), texParameterf: (...args) => recorded.push(args)
    }
    filterTexture(gl, 0, {TEXTURE_MAX_ANISOTROPY_EXT:5}, level)
    assert.deepEqual(recorded,[[0,1,4],[0,2,3],[0,5,level]])
  }
})
