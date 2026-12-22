import assert from 'node:assert/strict'
import {
  createSheetDocument,
  normalizeSheetDocument,
  normalizeSheetPreview,
  sliceSheetPreview,
} from './sheetModel'
import { buildGfmTableWorkbook, trimGfmTableData } from './gfmTableWorkbook'

const doc = createSheetDocument({ title: 'Budget', now: 123 })
assert.match(doc.id, /^sht_/)
assert.equal(doc.schemaVersion, 1)
assert.equal(doc.title, 'Budget')
assert.equal(doc.revision, 1)
assert.equal(doc.createdAt, 123)
assert.ok(doc.snapshot.sheetOrder.length > 0)
assert.deepEqual(doc.preview.rows, [])

const normalized = normalizeSheetDocument(JSON.parse(JSON.stringify(doc)))
assert.ok(normalized)
assert.equal(normalized?.id, doc.id)
assert.equal(normalized?.title, 'Budget')
assert.equal(normalizeSheetDocument({ ...doc, schemaVersion: 2 }), null)
assert.equal(normalizeSheetDocument({ ...doc, id: 'bad id' }), null)
assert.equal(normalizeSheetDocument({ ...doc, revision: 0 }), null)
assert.equal(normalizeSheetDocument({ ...doc, preview: { nope: true } }), null)

const preview = normalizeSheetPreview({
  rows: [['a', 'b'], ['1', '2']],
  alignments: ['left', 'right'],
  range: 'A1:B2',
  totalRows: 2,
  totalColumns: 2,
  truncated: false,
})
assert.ok(preview)
assert.deepEqual(preview?.rows[1], ['1', '2'])
const sliced = sliceSheetPreview(preview!, 'B1:B2')
assert.deepEqual(sliced.rows, [['b'], ['2']])
assert.deepEqual(sliced.alignments, ['right'])
assert.equal(sliceSheetPreview(preview!, null), preview)
assert.equal(sliceSheetPreview(preview!, 'not-a-range'), preview)

// GFM editor workbook is a plain snapshot: strings stay strings and GFM
// alignment is applied through style ids. No DOM or Univer runtime is needed.
const workbook = buildGfmTableWorkbook(
  [['Name', 'Value'], ['A', '10']],
  ['left', 'right']
)
const sheet = workbook.sheets[workbook.sheetOrder[0]]
assert.ok(sheet)
assert.equal(sheet.cellData[0][0].v, 'Name')
assert.equal(sheet.cellData[0][0].t, 1)
assert.equal(sheet.cellData[0][0].s, 'mdp-gfm-align-left')
assert.equal(sheet.cellData[0][1].s, 'mdp-gfm-align-right')
assert.ok(sheet.rowCount >= 50)
assert.ok(sheet.columnCount >= 10)

const trimmed = trimGfmTableData(
  [['a', 'b', ''], ['1', '2', ''], ['', '', '']],
  ['left', 'center', 'none']
)
assert.deepEqual(trimmed.rows, [['a', 'b'], ['1', '2']])
assert.deepEqual(trimmed.alignments, ['left', 'center'])

console.log('sheetModel tests passed')
