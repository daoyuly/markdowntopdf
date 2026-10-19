import assert from 'node:assert/strict'
import {
  computeCanvasSliceStarts,
  findPreferableBreakY,
  packBlocksIntoPages,
} from './pdfPagination'

// --- packBlocksIntoPages ---

{
  const pages = packBlocksIntoPages([100, 100, 100], 250)
  assert.deepEqual(pages, [[0, 1], [2]], 'should not split mid-block across pages')
}

{
  const pages = packBlocksIntoPages([100, 80, 40], 200)
  assert.deepEqual(pages, [[0, 1], [2]], 'heading-sized block must stay intact with following content when it fits')
}

{
  // Repro pattern from DOCUMENT NAME.pdf: a section heading near the page
  // boundary must move wholly to the next page — never be bisected.
  const pages = packBlocksIntoPages([180, 36, 80], 200)
  assert.deepEqual(
    pages,
    [[0], [1, 2]],
    'heading near page end moves intact to next page with following body'
  )
}

{
  // Heading marked keepWithNext must not sit alone at page bottom
  const pages = packBlocksIntoPages(
    [150, 30, 80],
    200,
    [false, true, false]
  )
  assert.deepEqual(
    pages,
    [[0], [1, 2]],
    'keepWithNext heading pulls following body onto the next page'
  )
}

{
  const pages = packBlocksIntoPages([500], 200)
  assert.deepEqual(pages, [[0]], 'oversized block gets its own page')
}

// --- findPreferableBreakY ---

{
  const whiteRows = new Set([180, 181, 182])
  const breakY = findPreferableBreakY(
    (y) => whiteRows.has(y),
    0,
    200,
    40
  )
  assert.equal(breakY, 182, 'should pick nearest white row below ideal break')
}

{
  const breakY = findPreferableBreakY(() => false, 0, 200, 40)
  assert.equal(breakY, 200, 'falls back to ideal break when no white row')
}

{
  // Block boundary (e.g. before 教育背景 heading) beats white-row heuristic
  const breakY = findPreferableBreakY(
    (y) => y === 195,
    0,
    200,
    80,
    [40, 120, 170]
  )
  assert.equal(breakY, 170, 'prefers DOM block boundary over white row')
}

// --- computeCanvasSliceStarts ---

{
  const starts = computeCanvasSliceStarts(500, 200, () => false)
  assert.deepEqual(starts, [0, 200, 400])
}

{
  const white = new Set([190])
  const starts = computeCanvasSliceStarts(500, 200, (y) => white.has(y), 20)
  assert.equal(starts[1], 190, 'first break should snap to white row')
}

console.log('pdfPagination tests passed')
