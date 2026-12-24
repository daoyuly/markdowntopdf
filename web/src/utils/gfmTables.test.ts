import assert from 'node:assert/strict'
import {
  buildGfmTable,
  createTableSession,
  escapeGfmCell,
  findGfmTables,
  normalizeGfmTableLeadIns,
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

// A sentence glued to the table header is recovered as a separate paragraph.
const gluedLead = [
  '兼容这种表格 | 异常 | 真正丢的东西 | 通常靠哪些机制接住 |',
  '| --- | --- | --- |',
  '| 搜索过程中服务器重启 | 已完成的搜索结果 | 任务表、断点恢复、执行日志 |',
].join('\n')
const normalizedLead = normalizeGfmTableLeadIns(gluedLead)
assert.equal(normalizedLead, [
  '兼容这种表格',
  '| 异常 | 真正丢的东西 | 通常靠哪些机制接住 |',
  '| --- | --- | --- |',
  '| 搜索过程中服务器重启 | 已完成的搜索结果 | 任务表、断点恢复、执行日志 |',
].join('\n'))
assert.equal(normalizedLead.length, gluedLead.length, 'normalization preserves every source offset')
assert.equal(normalizeGfmTableLeadIns(normalizedLead), normalizedLead, 'normalization is idempotent')

const gluedTables = findGfmTables(gluedLead)
assert.equal(gluedTables.length, 1)
assert.equal(gluedTables[0].start, gluedLead.indexOf('| 异常'))
assert.deepEqual(gluedTables[0].rows, [
  ['异常', '真正丢的东西', '通常靠哪些机制接住'],
  ['搜索过程中服务器重启', '已完成的搜索结果', '任务表、断点恢复、执行日志'],
])
assert.deepEqual(gluedTables[0].alignments, ['none', 'none', 'none'])

// Editing one cell keeps the introducing sentence and the recovered table.
const editedGlued = replaceGfmTable(
  gluedLead,
  gluedTables[0],
  [gluedTables[0].rows[0], ['搜索过程中服务器重启', '已完成的搜索结果', '任务表、断点恢复、执行日志（已验证）']],
  gluedTables[0].alignments
)
assert.ok(editedGlued?.startsWith('兼容这种表格 | 异常 |'))
assert.equal(findGfmTables(editedGlued!)[0].rows[1][2], '任务表、断点恢复、执行日志（已验证）')
assert.equal(findGfmTables(editedGlued!)[0].start, gluedTables[0].start)
assert.equal(replaceGfmTable(gluedLead, gluedTables[0], gluedTables[0].rows, gluedTables[0].alignments), gluedLead)

// Valid table variants and fenced examples stay byte-for-byte unchanged.
const noLeadPipe = 'A | B\n| --- | --- |\n| 1 | 2 |'
const alignedLeadPipe = '| A | B |\n| :--- | ---: |\n| 1 | 2 |'
assert.equal(normalizeGfmTableLeadIns(noLeadPipe), noLeadPipe)
assert.equal(normalizeGfmTableLeadIns(alignedLeadPipe), alignedLeadPipe)
const fencedGlued = ['```md', gluedLead, '```', '', gluedLead].join('\n')
const normalizedFenced = normalizeGfmTableLeadIns(fencedGlued)
assert.ok(normalizedFenced.startsWith('```md\n' + gluedLead + '\n```'), 'fenced code is untouched')
assert.equal(findGfmTables(fencedGlued).length, 1, 'only the table outside the fence is recovered')

// Toolbar sessions target the table under the caret or insert a fresh block.
const edit = createTableSession(markdown, markdown.indexOf('Mid'))
assert.equal(edit.source, markdown.slice(tables[0].start, tables[0].end))
assert.deepEqual(edit.rows, tables[0].rows)
const insert = createTableSession('前后', 1)
assert.equal(insert.start, insert.end)
assert.equal(insert.source, '')
assert.equal(replaceGfmTable('文档已改变', insert, [['A']], ['none']), null)
const inserted = replaceGfmTable('前后', insert, [['A'], ['B']], ['none'])
assert.equal(inserted, '前\n\n| A |\n| --- |\n| B |\n\n后')
assert.deepEqual(findGfmTables(inserted)[0].rows, [['A'], ['B']])
const narrower = replaceGfmTable(markdown, edit, edit.rows.map(row => row.slice(0, 2)), edit.alignments.slice(0, 2))
assert.ok(narrower)
assert.deepEqual(findGfmTables(narrower)[0].rows, edit.rows.map(row => row.slice(0, 2).map(escapeGfmCell)))

console.log('gfmTables tests passed')
