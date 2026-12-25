import assert from 'node:assert/strict'
import { useSheetStore } from '../stores/sheetStore'
import { buildSharePackage, parseSharePackage, restoreSharePackage, shareResourceFlags } from './sharePackage'
import { createLocalDocument } from './localDocuments'
import { createSheetBlock, findSheetBlocks } from './sheetBlocks'
import { createSheetDocument, type SheetDocument } from './sheetModel'

const run = async () => {
  const local = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', { value: {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => local.set(key, value),
    removeItem: (key: string) => local.delete(key),
  } })
  Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined })
  const source = createSheetDocument({
    title: 'Example',
    preview: {
      rows: [['Public', 'Private'], ['100', 'secret']],
      alignments: ['left', 'right'], range: 'A1:B2',
      totalRows: 2, totalColumns: 2, truncated: false,
    },
  })
  source.snapshot.sheets[source.snapshot.sheetOrder[0]].cellData = {
    1: { 0: { v: 100, f: '=10*10' }, 1: { v: 'secret' } },
  }
  const saved = new Map<string, SheetDocument>()
  useSheetStore.setState({
    docs: { [source.id]: source },
    createSheet: async options => {
      const doc = createSheetDocument(options)
      saved.set(doc.id, doc)
      return doc
    },
    deleteSheet: async id => { saved.delete(id) },
  })

  const block = createSheetBlock(source.id, { rows: source.preview.rows, range: 'A1:A2' })
  const image = '![picture][mdp-drawing-123]\n\n[mdp-drawing-123]: data:image/png;base64,AAAA'
  const doc = createLocalDocument({ title: 'Test', content: [block, block, image].join('\n\n') })
  const key = (id: string) => `mdp_drawing_scene_v1:${id}:mdp-drawing-123`
  local.set(key(doc.id), JSON.stringify({
    elements: [{ id: 'rect', type: 'rectangle' }, { id: 'removed', type: 'text', isDeleted: true, text: 'secret' }],
    files: { stale: { id: 'stale', dataURL: 'secret' } },
    appState: { name: 'secret' },
  }))
  local.set('mdp_drawing_scene_v1:' + doc.id, '{"elements":[{"text":"secret"}]}')
  assert.deepEqual(shareResourceFlags(doc.content), { hasSheets: true, hasDrawings: true })
  const visible = await buildSharePackage(doc, false)
  assert.equal(visible.drawings.length, 0)
  assert.equal(visible.degraded, false)
  assert.ok(visible.content.includes(image) && !JSON.stringify(visible).includes('rectangle'))
  const pkg = await buildSharePackage(doc, false, true)
  const json = JSON.stringify(pkg)
  assert.ok(!json.includes('secret') && !json.includes('Private') && !json.includes('10*10'))
  assert.ok(!json.includes(source.id))
  assert.equal(pkg.degraded, false)
  assert.equal(pkg.sheets.length, 1)
  assert.equal(pkg.drawings.length, 1)
  assert.deepEqual(pkg.sheets[0].preview.rows, [['Public'], ['100']])
  assert.equal(findSheetBlocks(pkg.content)[0].range, null)
  useSheetStore.setState({ loadError: null })
  const copy = await restoreSharePackage(parseSharePackage(JSON.parse(json)), 'new')
  const blocks = findSheetBlocks(copy.content)
  assert.equal(blocks.length, 2)
  assert.notEqual(blocks[0].id, source.id)
  assert.equal(blocks[0].id, blocks[1].id)
  assert.ok(local.has(key('new')))
  const workbook = saved.get(blocks[0].id)!.snapshot
  assert.equal(workbook.sheets[workbook.sheetOrder[0]].cellData![1][0].v, '100')
  await copy.rollback()
  assert.equal(saved.size, 0)
  assert.ok(!local.has(key('new')) && local.has(key(doc.id)))

  const full = await buildSharePackage(doc, true, true)
  const restored = await restoreSharePackage(full, 'another')
  const [ref] = findSheetBlocks(restored.content)
  const fullWorkbook = saved.get(ref.id)!.snapshot
  assert.notEqual(fullWorkbook.id, source.snapshot.id)
  assert.equal(fullWorkbook.sheets[fullWorkbook.sheetOrder[0]].cellData![1][0].f, '=10*10')
  assert.equal(ref.range, 'A1:A2')
  await assert.rejects(restoreSharePackage(full, 'another'), /invalid/)
  assert.deepEqual([...saved.keys()], [ref.id])
  await restored.rollback()

  source.preview.rows.push(['do-not-share', 'visible-third-row'])
  const restricted = await buildSharePackage({
    ...doc, content: createSheetBlock(source.id, { range: 'B2:B3' }),
  }, true)
  useSheetStore.setState({ loadError: 'unavailable' })
  const fallback = await restoreSharePackage(restricted, 'offline')
  assert.ok(restricted.degraded)
  assert.equal(findSheetBlocks(fallback.content)[0].range, null)
  const forwarded = await buildSharePackage({ ...doc, content: fallback.content }, false)
  assert.ok(forwarded.content.includes('secret') && forwarded.content.includes('visible-third-row'))
  assert.ok(!forwarded.content.includes('do-not-share'))
  useSheetStore.setState({ loadError: null })

  const excess = Array.from({ length: 128 }, (_, index) => ({ ...pkg.sheets[0], id: 'shared_' + index }))
  const oversized = { ...pkg, sheets: excess, content: [image, ...excess.map(s => createSheetBlock(s.id))].join('\n\n') }
  assert.throws(() => parseSharePackage(oversized), /invalid/)
  await assert.rejects(restoreSharePackage(oversized, 'excess'), /invalid/)
  assert.equal(saved.size, 0)

  const missing = await buildSharePackage({ ...doc, id: 'other', content: doc.content.replaceAll(source.id, 'not-found') }, false)
  assert.ok(missing.degraded)
  assert.ok(!JSON.stringify(missing).includes('secret'))
  assert.ok(missing.content.includes('Public') && missing.content.includes(image))
  const example = '````md\n' + block + '\n````'
  assert.equal((await buildSharePackage({ ...doc, content: example }, true)).sheets.length, 0)
  await assert.rejects(buildSharePackage({ ...doc, content: block.replace('A1:A2', 'Z9:Z8') }, false), /invalid/)
  assert.throws(() => parseSharePackage({ ...pkg, version: 200 }))
  assert.throws(() => parseSharePackage({ ...pkg, content: 'no references' }))
  assert.throws(() => parseSharePackage({ ...pkg, sheets: [{ ...pkg.sheets[0], snapshot: {} }] }))
  assert.throws(() => parseSharePackage({ ...pkg, content: '<code data-sheet-id="private">' }))
  assert.throws(() => parseSharePackage({ ...pkg, bad: JSON.parse('{"__proto__":{}}') }))
  console.log('sharePackage tests passed')
}

void run()
