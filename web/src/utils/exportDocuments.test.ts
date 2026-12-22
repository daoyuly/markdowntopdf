import assert from 'node:assert/strict'
import { buildDocumentsExport, makeExportArchiveName, assignMarkdownFileNames } from './exportDocuments'
import type { LocalDocument } from './localDocuments'

const documents: LocalDocument[] = [
  { id: 'a', title: 'README', content: '# First\n\n第一份内容', createdAt: 1, updatedAt: 2 },
  { id: 'b', title: 'readme', content: 'second', createdAt: 3, updatedAt: 4 },
  { id: 'c', title: 'a/b:c*?"<>|', content: 'unsafe-name', createdAt: 5, updatedAt: 6 },
  { id: 'd', title: '   ', content: 'empty-title', createdAt: 7, updatedAt: 8 },
  { id: 'e', title: 'CON', content: 'reserved', createdAt: 9, updatedAt: 10 },
  { id: 'f', title: 'NUL.notes', content: 'reserved with extension', createdAt: 11, updatedAt: 12 },
]

const names = assignMarkdownFileNames(documents, '未命名文档')
assert.equal(names.length, documents.length)
assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length)
assert.equal(names[0], 'README.md')
assert.equal(names[1], 'readme (2).md')
assert.ok(!/[<>:"/\\|?*]/.test(names[2]), 'unsafe filename characters are replaced')
assert.equal(names[3], '未命名文档.md')
assert.equal(names[4], 'CON-document.md')
assert.equal(names[5], 'NUL.notes-document.md')

const exportedAt = new Date(2026, 11, 22, 15, 7)
const result = await buildDocumentsExport(documents, { untitledLabel: '未命名文档', exportedAt })
assert.equal(result.fileName, 'markdowntopdf-markdown-2026-12-22-1507.zip')
assert.equal(makeExportArchiveName(exportedAt), result.fileName)
assert.equal(result.manifest.version, 1)
assert.equal(result.manifest.documents.length, documents.length)
assert.equal(result.manifest.documents[0].contentLength, documents[0].content.length)
assert.ok(typeof result.manifest.exportedAt === 'string' && !Number.isNaN(Date.parse(result.manifest.exportedAt)))

const { unzipSync, strFromU8 } = await import('fflate')
const entries = unzipSync(result.bytes)
assert.ok(entries['manifest.json'])
assert.deepEqual(new Set(Object.keys(entries)), new Set(['README.md', 'readme (2).md', 'a-b-c------.md', '未命名文档.md', 'CON-document.md', 'NUL.notes-document.md', 'manifest.json']))
assert.equal(strFromU8(entries['README.md']), documents[0].content)
assert.equal(strFromU8(entries['a-b-c------.md']), 'unsafe-name')
assert.equal(strFromU8(entries[names[4]]), 'reserved')
const manifest = JSON.parse(strFromU8(entries['manifest.json']))
assert.equal(manifest.format, 'markdowntopdf-markdown-export')
assert.equal(manifest.documents[0].fileName, 'README.md')
assert.equal(manifest.documents[1].fileName, 'readme (2).md')
assert.equal(manifest.exportedAt, exportedAt.toISOString())
assert.equal(manifest.documents[0].id, 'a')

const empty = await buildDocumentsExport([], { untitledLabel: '未命名文档', exportedAt })
assert.equal(empty.manifest.documents.length, 0)
assert.deepEqual(Object.keys(unzipSync(empty.bytes)), ['manifest.json'])

console.log('exportDocuments tests passed')

// Referenced sheets are packaged beside the Markdown files and their generated
// fallback tables are refreshed for the export without touching the source.
const { createSheetBlock } = await import('./sheetBlocks')
const sheetId = 'sht_test-sheet-1'
const sheetBlock = createSheetBlock(sheetId, {
  rows: [['old', 'value']],
  alignments: ['left', 'none'],
})
const docWithSheet: LocalDocument = {
  id: 'with-sheet',
  title: 'With sheet',
  content: `# Doc\n\n${sheetBlock}\n\nafter`,
  createdAt: 11,
  updatedAt: 12,
}
const sheetDoc = {
  schemaVersion: 1,
  id: sheetId,
  title: 'Budget',
  revision: 3,
  snapshot: { id: 'wb-test' },
  preview: {
    rows: [['new', 'value'], ['1', '2']],
    alignments: ['center', 'right'],
    range: 'A1:B2',
    totalRows: 2,
    totalColumns: 2,
    truncated: false,
  },
  createdAt: 20,
  updatedAt: 21,
} as unknown as import('./sheetModel').SheetDocument
const unusedSheet = { ...sheetDoc, id: 'sht_unused-sheet' }
const withSheets = await buildDocumentsExport([docWithSheet], {
  untitledLabel: '未命名文档',
  exportedAt,
  sheets: [sheetDoc, unusedSheet],
})
const zipped = unzipSync(withSheets.bytes)
assert.ok(zipped['sheets/sht_test-sheet-1.json'], 'referenced sheet snapshot is included')
assert.equal(zipped['sheets/sht_unused-sheet.json'], undefined, 'unreferenced sheet is not included')
const exportedMarkdown = strFromU8(zipped['With sheet.md'])
assert.ok(exportedMarkdown.includes('| new | value |'))
assert.ok(exportedMarkdown.includes('| 1 | 2 |'))
assert.ok(exportedMarkdown.includes('| :---: | ---: |'))
assert.equal(withSheets.manifest.sheets?.length, 1)
assert.equal(withSheets.manifest.sheets?.[0].id, sheetId)
assert.equal(withSheets.manifest.sheets?.[0].fileName, 'sheets/sht_test-sheet-1.json')
assert.equal(withSheets.manifest.documents[0].contentLength, exportedMarkdown.length)
const exportedSheet = JSON.parse(strFromU8(zipped['sheets/sht_test-sheet-1.json']))
assert.equal(exportedSheet.id, sheetId)
assert.equal(exportedSheet.preview.rows[0][0], 'new')

console.log('exportDocuments sheet tests passed')
