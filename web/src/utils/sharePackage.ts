import type { Root, Content } from 'mdast'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { initializeSheetStore, useSheetStore } from '../stores/sheetStore'
import { isDrawingLabel } from './drawingReferences'
import { buildGfmTableWorkbook } from './gfmTableWorkbook'
import type { LocalDocument } from './localDocuments'
import { createSheetBlock, getSheetBlockFallbackTable, parseSheetBlockMeta, type SheetBlock } from './sheetBlocks'
import {
  createSheetId, normalizeSheetPreview, sliceSheetPreview,
  type SheetDocument, type SheetPreview,
} from './sheetModel'

type RecordValue = Record<string, unknown>
type SheetAsset = Pick<SheetDocument, 'id' | 'title' | 'preview'> & {
  snapshot?: SheetDocument['snapshot']
}
type DrawingAsset = { label: string; scene: RecordValue }

// Bound the number of local records that a single link can create, even if
// repeated tiny workbooks compress well below the byte limit.
const MAX_ASSETS = 128

export interface SharePackage {
  version: 1
  title: string
  content: string
  sheets: SheetAsset[]
  drawings: DrawingAsset[]
  degraded: boolean
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('invalid')
}

const record = (v: unknown): v is RecordValue =>
  !!v && typeof v === 'object' && !Array.isArray(v)

const safeKey = (key: string) => !(key in Object.prototype) && key !== 'prototype'

// These objects ultimately reach the spreadsheet and drawing libraries.
const validateTree = (value: unknown, depth = 0): void => {
  check(depth <= 64)
  if (Array.isArray(value)) value.forEach(item => validateTree(item, depth + 1))
  else if (record(value)) {
    for (const key of Object.keys(value)) {
      check(safeKey(key))
      validateTree(value[key], depth + 1)
    }
  } else if (typeof value === 'number') check(Number.isFinite(value))
}

const sceneKey = (id: string, label: string) => `mdp_drawing_scene_v1:${id}:${label}`

// Keep only the image-specific scene, never the last canvas for the document,
// deleted objects, unreferenced image files, or other user preferences.
const readScene = (value: unknown): RecordValue => {
  check(record(value) && Array.isArray(value.elements))
  const elements = value.elements.filter(el => record(el) && !el.isDeleted)
  const files: RecordValue = {}
  for (const element of elements) {
    check(typeof element.type === 'string' && typeof element.id === 'string' && safeKey(element.id))
    if (!element.fileId) continue
    const id = element.fileId
    check(typeof id === 'string' && safeKey(id) && record(value.files))
    const file = value.files[id]
    check(record(file) && file.id === id && typeof file.dataURL === 'string' &&
      /^data:image\/(?:png|jpeg|jpg|webp|gif|avif|bmp);base64,[A-Za-z0-9+/=]+$/i.test(file.dataURL))
    files[id] = file
  }
  const state = record(value.appState) ? value.appState : {}
  return { elements, files, appState: {
    viewBackgroundColor: typeof state.viewBackgroundColor === 'string' ? state.viewBackgroundColor : '#ffffff',
    gridSize: typeof state.gridSize === 'number' ? state.gridSize : null,
  } }
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath)

// Match the editor's Markdown parser, including quoted fences. Never resolve
// references from Markdown examples inside another code block.
const references = (content: string) => {
  const blocks: SheetBlock[] = []
  const images = new Set<string>()
  const png = new Set<string>()
  const visit = (node: Root | Content) => {
    if (node.type === 'imageReference' && isDrawingLabel(node.identifier)) images.add(node.identifier)
    if (node.type === 'definition' && /^data:image\/png;base64,/i.test(node.url)) png.add(node.identifier)
    // Raw HTML cannot be allowed to look up a recipient's local workbook.
    if (node.type === 'html') check(!/data-sheet-id\s*=/i.test(node.value))
    if (node.type === 'code' && node.lang?.toLowerCase() === 'sheet') {
      const meta = parseSheetBlockMeta(node.meta ?? '')
      if (!meta) return
      check(!/\brange\s*=/i.test(node.meta ?? '') || meta.range)
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      check(start !== undefined && end !== undefined)
      blocks.push({ ...meta, start, end, fallback: node.value })
    }
    if ('children' in node) node.children.forEach(visit)
  }
  visit(parser.parse(content))
  return { blocks, drawings: [...images].filter(label => png.has(label)) }
}

export const shareResourceFlags = (content: string) => {
  try {
    const { blocks, drawings } = references(content)
    return { hasSheets: blocks.length > 0, hasDrawings: drawings.length > 0 }
  } catch {
    // A malformed document is rejected by buildSharePackage, not by rendering the dialog.
    return { hasSheets: false, hasDrawings: false }
  }
}

const rewrite = (content: string, blocks: SheetBlock[], replace: (block: SheetBlock) => string) => {
  let offset = 0
  const parts = []
  for (const block of blocks) {
    const prefix = content.slice(content.lastIndexOf('\n', block.start - 1) + 1, block.start)
      .replace(/[^>\s]/g, ' ')
    parts.push(content.slice(offset, block.start), replace(block).replace(/\n/g, '\n' + prefix))
    offset = block.end
  }
  return parts.join('') + content.slice(offset)
}

const displayedValues = (preview: SheetPreview, range: string | null) => {
  const sliced = sliceSheetPreview(preview, range)
  // The UI can fall back to displaying a full preview for an invalid range.
  // Sharing must never silently expand a restricted range.
  check(!range || sliced !== preview)
  const { rows, alignments } = sliced
  const width = rows[0]?.length ?? 0
  // SheetCanvas previews span at most 30 columns (AD).
  const column = (width > 26 ? 'A' : '') + String.fromCharCode(65 + (width - 1) % 26)
  return {
    rows, alignments, range: width ? `A1:${column}${rows.length}` : 'A1',
    totalRows: rows.length, totalColumns: width, truncated: false,
  }
}

export const buildSharePackage = async (
  doc: LocalDocument, fullSheets: boolean, includeDrawingSources = false
): Promise<SharePackage> => {
  const refs = references(doc.content)
  const drawings: DrawingAsset[] = []
  const sheets = new Map<string, SheetAsset>()
  // A saved scene can be newer than its visible PNG, including unexported edits.
  const selectedDrawings = includeDrawingSources ? refs.drawings : []
  if (selectedDrawings.length > MAX_ASSETS) throw new Error('tooLarge')
  let degraded = false
  for (const label of selectedDrawings) {
    try {
      const scene = readScene(JSON.parse(localStorage.getItem(sceneKey(doc.id, label)) ?? 'null'))
      drawings.push({ label, scene })
    } catch {
      degraded = true
    }
  }

  if (refs.blocks.length) await initializeSheetStore()
  const { docs } = useSheetStore.getState()
  const content = rewrite(doc.content, refs.blocks, block => {
    const source = Object.prototype.hasOwnProperty.call(docs, block.id) && docs[block.id]
    if (!source) {
      degraded = true
      // Keep fallbacks inert inside a sheet fence. Do not put an old, unsliced
      // whole-sheet fallback into a package for a restricted range.
      const fallback = getSheetBlockFallbackTable(block)
      if (!fallback || !block.range) return createSheetBlock('missing', fallback ?? {})
      const preview = { ...fallback, range: '', totalRows: 0, totalColumns: 0, truncated: false }
      const sliced = sliceSheetPreview(preview, block.range)
      return createSheetBlock('missing', sliced === preview ? {} : sliced)
    }
    const key = fullSheets ? block.id : block.id + ':' + (block.range ?? '')
    const preview = displayedValues(source.preview, block.range)
    let asset = sheets.get(key)
    if (!asset) {
      if (sheets.size + drawings.length >= MAX_ASSETS) throw new Error('tooLarge')
      asset = {
        id: 'shared_' + sheets.size,
        title: source.title,
        preview: fullSheets ? source.preview : preview,
        ...(fullSheets ? { snapshot: source.snapshot } : {}),
      }
      sheets.set(key, asset)
    }
    // Regenerate even the Markdown fallback: an old one can contain cells
    // that were removed or no longer belong to the embedded range.
    return createSheetBlock(asset.id, { ...preview, range: fullSheets ? block.range : null })
  })
  return parseSharePackage({ version: 1, title: doc.title, content, sheets: [...sheets.values()], drawings, degraded })
}

const validateSnapshot = (value: unknown): value is SheetDocument['snapshot'] => {
  check(record(value) && record(value.sheets) && record(value.styles) && Array.isArray(value.sheetOrder))
  check(typeof value.appVersion === 'string' && typeof value.locale === 'string')
  check(value.sheetOrder.length > 0 && value.sheetOrder.length === Object.keys(value.sheets).length)
  check(new Set(value.sheetOrder).size === value.sheetOrder.length)
  for (const id of value.sheetOrder) {
    check(typeof id === 'string' && safeKey(id))
    const sheet = value.sheets[id]
    check(record(sheet) && sheet.id === id && typeof sheet.name === 'string')
    check(typeof sheet.rowCount === 'number' && Number.isInteger(sheet.rowCount) && sheet.rowCount > 0 && sheet.rowCount <= 1048576)
    check(typeof sheet.columnCount === 'number' && Number.isInteger(sheet.columnCount) && sheet.columnCount > 0 && sheet.columnCount <= 16384)
    check(record(sheet.cellData))
    for (const [row, cells] of Object.entries(sheet.cellData)) {
      check(/^\d+$/.test(row) && Number(row) < sheet.rowCount && record(cells))
      for (const [column, cell] of Object.entries(cells)) {
        check(/^\d+$/.test(column) && Number(column) < sheet.columnCount && (cell === null || record(cell)))
      }
    }
  }
  return true
}

export const parseSharePackage = (value: unknown): SharePackage => {
  check(record(value) && value.version === 1 && typeof value.title === 'string' &&
    typeof value.content === 'string' && Array.isArray(value.sheets) && Array.isArray(value.drawings))
  check(value.sheets.length + value.drawings.length <= MAX_ASSETS)
  validateTree(value)
  const refs = references(value.content)
  const sheetIds = new Set(refs.blocks.map(block => block.id))
  const labels = new Set(refs.drawings)
  const sheets = value.sheets.map((asset): SheetAsset => {
    check(record(asset) && typeof asset.id === 'string' && /^shared_\d+$/.test(asset.id) &&
      sheetIds.delete(asset.id) && typeof asset.title === 'string' && record(asset.preview))
    const { rows, alignments } = asset.preview
    check(Array.isArray(rows) && rows.length <= 100 && Array.isArray(alignments) && alignments.length <= 30)
    check(rows.every(row => Array.isArray(row) && row.length <= 30 && row.every(cell => typeof cell === 'string')))
    const preview = normalizeSheetPreview(asset.preview)
    check(preview)
    const { id, title, snapshot } = asset
    if (snapshot !== undefined && validateSnapshot(snapshot)) return { id, title, preview, snapshot }
    return { id, title, preview }
  })
  const drawings = value.drawings.map((asset): DrawingAsset => {
    check(record(asset) && typeof asset.label === 'string' && labels.delete(asset.label))
    return { label: asset.label, scene: readScene(asset.scene) }
  })
  return {
    version: 1, title: value.title, content: value.content, sheets, drawings,
    degraded: value.degraded === true || sheetIds.size > 0,
  }
}

export const restoreSharePackage = async (pkg: SharePackage, newDocumentId: string) => {
  check(/^[\w-]+$/.test(newDocumentId))
  check(pkg.sheets.length + pkg.drawings.length <= MAX_ASSETS)
  const { blocks } = references(pkg.content)
  const ids = new Map<string, string>()
  const created: string[] = []
  const keys: string[] = []
  const rollback = async () => {
    for (const key of keys.splice(0)) localStorage.removeItem(key)
    await Promise.allSettled(created.splice(0).map(id => useSheetStore.getState().deleteSheet(id)))
  }
  try {
    if (pkg.sheets.length) await initializeSheetStore()
    for (const asset of pkg.sheets) {
      if (useSheetStore.getState().loadError) {
        pkg.degraded = true
        break
      }
      const { title, preview } = asset
      const snapshot = asset.snapshot ?? buildGfmTableWorkbook(preview.rows, preview.alignments)
      const copy = await useSheetStore.getState().createSheet({
        title, preview, snapshot: { ...snapshot, id: 'wb-' + createSheetId(), name: title },
      })
      created.push(copy.id)
      ids.set(asset.id, copy.id)
    }
    for (const { label, scene } of pkg.drawings) {
      const key = sceneKey(newDocumentId, label)
      check(localStorage.getItem(key) === null)
      localStorage.setItem(key, JSON.stringify(scene))
      keys.push(key)
    }
    const content = rewrite(pkg.content, blocks, block => {
      // Even a missing workbook must never bind to a recipient's existing ID.
      const restoredId = ids.get(block.id)
      const id = restoredId ?? createSheetId()
      const marker = /^`{3,}|^~{3,}/.exec(pkg.content.slice(block.start, block.end))?.[0]
      check(marker)
      // The fallback already contains the selected cells. Without the full
      // workbook, keeping the source coordinates would crop it again on reshare.
      const range = restoredId && block.range ? ` range="${block.range}"` : ''
      return `${marker}sheet id="${id}"${range}\n${block.fallback}\n${marker}`
    })
    return { content, rollback }
  } catch (error) {
    await rollback()
    throw error
  }
}
