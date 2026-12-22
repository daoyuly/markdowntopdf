import assert from 'node:assert/strict'
import {
  buildGfmTable,
  escapeGfmCell,
  findGfmTables,
  replaceGfmTable,
  splitGfmRow,
} from './gfmTables'

assert.deepEqual(splitGfmRow('| a | b |'), ['a', 'b'])
assert.deepEqual(splitGfmRow('a | b |'), ['a', 'b'])
assert.deepEqual(splitGfmRow('| | b |'), ['', 'b'])
assert.deepEqual(splitGfmRow('| a \\| not split | b |'), ['a \\| not split', 'b'])
assert.deepEqual(splitGfmRow('| `a|b` | c |'), ['`a|b`', 'c'])
assert.deepEqual(splitGfmRow('| **bold** | [link](https://x.test/a_b) |'), [
  '**bold**',
  '[link](https://x.test/a_b)',
])

const markdown = [
  '# Title',
  '',
  'before',
  '| Left | **Mid** | Right |',
  '| :--- | :---: | ---: |',
  '| a | b | c |',
  '| d | `e|f` | g \\| h |',
  '',
  '```md',
  '| code | table |',
  '| --- | --- |',
  '| ignored | here |',
  '```',
  '',
  '| later |',
  '| --- |',
  '| x |',
  '',
].join('\n')

const tables = findGfmTables(markdown)
assert.equal(tables.length, 2)
assert.deepEqual(tables[0].rows, [
  ['Left', '**Mid**', 'Right'],
  ['a', 'b', 'c'],
  ['d', '`e|f`', 'g \\| h'],
])
assert.deepEqual(tables[0].alignments, ['left', 'center', 'right'])
assert.equal(markdown.slice(tables[0].start, tables[0].end).startsWith('| Left |'), true)
assert.equal(markdown.slice(tables[0].start, tables[0].end).endsWith('h |'), true)

let next = replaceGfmTable(
  markdown,
  tables[0],
  [tables[0].rows[0], ['a', 'B', 'c'], tables[0].rows[2]],
  tables[0].alignments
)
assert.ok(next && next !== markdown)
assert.ok(next?.includes('| a | B | c |'))
assert.ok(next?.includes('| d | `e|f` | g \\| h |'), 'unchanged row stays byte-for-byte')
assert.ok(next?.includes('| :--- | :---: | ---: |'), 'unchanged delimiter stays byte-for-byte')
assert.ok(next?.startsWith('# Title\n\nbefore\n'))
assert.ok(next?.includes('| later |\n| --- |\n| x |'))
assert.equal(findGfmTables(next!)[0].rows[1][1], 'B')

// A no-op save must not create any diff at all.
assert.equal(replaceGfmTable(markdown, tables[0], tables[0].rows, tables[0].alignments), markdown)

// Column alignment changes only need the delimiter row replaced.
next = replaceGfmTable(markdown, tables[0], tables[0].rows, ['right', 'none', 'left'])
assert.ok(next?.includes('| ---: | --- | :--- |'))
assert.ok(next?.includes('| a | b | c |'))
assert.deepEqual(findGfmTables(next!)[0].alignments, ['right', 'none', 'left'])

// Adding a row rebuilds the table.
next = replaceGfmTable(
  markdown,
  tables[0],
  [...tables[0].rows, ['new', 'row', 'here']],
  tables[0].alignments
)
assert.ok(next?.includes('| new | row | here |'))
assert.equal(findGfmTables(next!)[0].rows.length, 4)
assert.ok(next?.includes('| code | table |'), 'other content is untouched')

// Escaping: pipes, line breaks and already escaped pipes.
assert.equal(escapeGfmCell('a | b'), 'a \\| b')
assert.equal(escapeGfmCell('a \\| b'), 'a \\| b')
assert.equal(escapeGfmCell('a\nb'), 'a<br>b')
const built = buildGfmTable(
  [
    ['H1', 'H2'],
    ['a | b', 'multi\nline'],
  ],
  ['center', 'none']
)
assert.ok(built.includes('| a \\| b | multi<br>line |'))
const rebuilt = findGfmTables(built)[0]
assert.deepEqual(rebuilt.rows, [
  ['H1', 'H2'],
  ['a \\| b', 'multi<br>line'],
])
assert.deepEqual(rebuilt.alignments, ['center', 'none'])

console.log('gfmTables tests passed')
