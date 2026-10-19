import assert from 'node:assert/strict'
import { computeTiledAnchors, shouldDrawWatermark } from './watermarkLayout'

{
  const a = computeTiledAnchors(800, 600, 200, 150)
  assert.ok(a.length >= 4)
  assert.ok(a.every((p) => p.x >= -200 && p.x <= 800 + 200))
}

{
  const sparse = computeTiledAnchors(800, 600, 400, 300)
  const dense = computeTiledAnchors(800, 600, 100, 100)
  assert.ok(dense.length > sparse.length)
}

assert.equal(shouldDrawWatermark(true, '机密'), true)
assert.equal(shouldDrawWatermark(true, '  '), false)
assert.equal(shouldDrawWatermark(false, '机密'), false)

console.log('watermarkLayout tests passed')
