import assert from 'node:assert/strict'
import {
  countSheetBlockReferences,
  createSheetBlock,
  findSheetBlocks,
  getSheetBlockFallbackTable,
  parseSheetBlockMeta,
  refreshSheetBlockFallbacks,
} from './sheetBlocks'

assert.deepEqual(parseSheetBlockMeta('id="sht_abc" range="A1:C4"'), {
  id: 'sht_abc',
  range: 'A1:C4',
})
assert.equal(parseSheetBlockMeta('id="bad id"'), null)
assert.equal(parseSheetBlockMeta('no-id'), null)

const block = createSheetBlock('sht_abc', {
  rows: [
    ['Name', 'Value'],
    ['A | B', '10'],
  ],
  alignments: ['left', 'right'],
})
assert.ok(block.startsWith('```sheet id="sht_abc"\n'))
assert.ok(block.includes('| Name | Value |'))
assert.ok(block.includes('| A \\| B | 10 |'))
assert.ok(block.endsWith('\n```'))

const markdown = `# doc\n\n${block}\n\nAfter`
const blocks = findSheetBlocks(markdown)
assert.equal(blocks.length, 1)
assert.equal(blocks[0].id, 'sht_abc')
assert.equal(markdown.slice(blocks[0].start, blocks[0].end), block)
assert.deepEqual(getSheetBlockFallbackTable(blocks[0])?.rows, [
  ['Name', 'Value'],
  ['A \\| B', '10'],
])
assert.equal(countSheetBlockReferences(markdown, 'sht_abc'), 1)
assert.equal(findSheetBlocks('```js\nsheet id="sht_abc"\n```').length, 0)

// Tilde fences and longer backtick fences are accepted; a shorter inner
// backtick run must not close the block.
const four = '````sheet id="sht_long"\n| a |\n| --- |\n| ``` |\n````'
const fourBlocks = findSheetBlocks(four)
assert.equal(fourBlocks.length, 1)
assert.equal(fourBlocks[0].id, 'sht_long')
assert.ok(fourBlocks[0].fallback.includes('| ``` |'))
assert.equal(findSheetBlocks('~~~sheet id="sht_tilde"\n| a |\n~~~')[0].id, 'sht_tilde')

// Replacing a generated fallback leaves surrounding text and inline content intact.
const refreshed = refreshSheetBlockFallbacks(markdown, {
  sht_abc: {
    rows: [
      ['Name', 'Value'],
      ['changed', '99'],
    ],
    alignments: ['center', 'right'],
  },
})
assert.ok(refreshed.includes('| changed | 99 |'))
assert.ok(refreshed.startsWith('# doc\n\n'))
assert.ok(refreshed.endsWith('\n\nAfter'))
assert.ok(refreshed.includes(':---:'))

// Sheets whose preview is unavailable are left untouched.
assert.equal(refreshSheetBlockFallbacks(markdown, {}), markdown)

console.log('sheetBlocks tests passed')
