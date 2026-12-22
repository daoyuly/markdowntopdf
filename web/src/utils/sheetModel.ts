import type { IWorkbookData } from '@univerjs/core'
import type { GfmTableAlignment } from './gfmTables'

export const SHEET_SCHEMA_VERSION = 1
export const SHEET_ID_PATTERN = /^[A-Za-z0-9_-]{3,100}$/

export interface SheetPreview {
  rows: string[][]
  alignments: GfmTableAlignment[]
  /** A1 notation of the used range that produced the preview. */
  range: string
  totalRows: number
  totalColumns: number
  truncated: boolean
}

export interface SheetDocument {
  schemaVersion: typeof SHEET_SCHEMA_VERSION
  id: string
  title: string
  revision: number
  snapshot: IWorkbookData
  preview: SheetPreview
  createdAt: number
  updatedAt: number
}

export const emptySheetPreview = (): SheetPreview => ({
  rows: [],
  alignments: [],
  range: 'A1',
  totalRows: 0,
  totalColumns: 0,
  truncated: false,
})

export const createSheetId = (): string => {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  return `sht_${uuid}`
}

export const createBlankSheetSnapshot = (title: string): IWorkbookData => {
  const sheetId = `sheet-${createSheetId().slice(4, 16)}`
  return {
    id: `wb-${createSheetId().slice(4, 16)}`,
    name: title,
    appVersion: '1.0.0',
    locale: 'enUS',
    styles: {},
    sheetOrder: [sheetId],
    sheets: {
      [sheetId]: {
        id: sheetId,
        name: 'Sheet1',
        tabColor: '',
        hidden: 0,
        rowCount: 1000,
        columnCount: 20,
        zoomRatio: 1,
        freeze: { xSplit: 0, ySplit: 0, startRow: -1, startColumn: -1 },
        scrollTop: 0,
        scrollLeft: 0,
        defaultColumnWidth: 88,
        defaultRowHeight: 24,
        mergeData: [],
        cellData: {},
        rowData: {},
        columnData: {},
        showGridlines: 1,
        rowHeader: { width: 46, hidden: 0 },
        columnHeader: { height: 20, hidden: 0 },
      },
    },
  } as unknown as IWorkbookData
}

export const createSheetDocument = (
  options: { title?: string; snapshot?: IWorkbookData; preview?: SheetPreview; now?: number } = {}
): SheetDocument => {
  const now = options.now ?? Date.now()
  const title = options.title?.trim() || 'Untitled sheet'
  return {
    schemaVersion: SHEET_SCHEMA_VERSION,
    id: createSheetId(),
    title,
    revision: 1,
    snapshot: options.snapshot ?? createBlankSheetSnapshot(title),
    preview: options.preview ?? emptySheetPreview(),
    createdAt: now,
    updatedAt: now,
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const normalizeSheetPreview = (value: unknown): SheetPreview | null => {
  if (!isRecord(value) || !Array.isArray(value.rows)) return null
  const rows: string[][] = []
  for (const row of value.rows) {
    if (!Array.isArray(row)) return null
    rows.push(row.map((cell) => (typeof cell === 'string' ? cell : String(cell ?? ''))))
  }
  const alignments = Array.isArray(value.alignments)
    ? value.alignments.map((item) =>
        item === 'left' || item === 'right' || item === 'center' ? item : 'none'
      )
    : []
  const asCount = (item: unknown, fallback: number) =>
    typeof item === 'number' && Number.isFinite(item) && item >= 0 ? item : fallback
  return {
    rows,
    alignments: alignments.slice(0, Math.max(alignments.length, rows[0]?.length ?? 0)),
    range: typeof value.range === 'string' ? value.range : 'A1',
    totalRows: asCount(value.totalRows, rows.length),
    totalColumns: asCount(value.totalColumns, rows[0]?.length ?? 0),
    truncated: value.truncated === true,
  }
}

/** Validate JSON read from IndexedDB before trusting it as an editable sheet. */
export const normalizeSheetDocument = (value: unknown): SheetDocument | null => {
  if (!isRecord(value)) return null
  if (value.schemaVersion !== SHEET_SCHEMA_VERSION) return null
  if (typeof value.id !== 'string' || !SHEET_ID_PATTERN.test(value.id)) return null
  if (typeof value.title !== 'string' || value.title.trim() === '') return null
  if (!isRecord(value.snapshot)) return null
  if (typeof value.revision !== 'number' || !Number.isFinite(value.revision) || value.revision < 1) {
    return null
  }
  const preview = normalizeSheetPreview(value.preview)
  if (!preview) return null
  const now = Date.now()
  return {
    schemaVersion: SHEET_SCHEMA_VERSION,
    id: value.id,
    title: value.title,
    revision: value.revision,
    snapshot: value.snapshot as unknown as IWorkbookData,
    preview,
    createdAt: typeof value.createdAt === 'number' ? value.createdAt : now,
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : now,
  }
}

/**
 * Slice a preview by the block's optional A1 range. Returns the full preview
 * when the range is absent or invalid.
 */
export const sliceSheetPreview = (preview: SheetPreview, range: string | null): SheetPreview => {
  if (!range) return preview
  const match = /^([A-Z]+)([0-9]+)(?::([A-Z]+)([0-9]+))?$/i.exec(range.trim())
  if (!match) return preview
  const columnIndex = (letters: string): number => {
    let index = 0
    for (const letter of letters.toUpperCase()) {
      index = index * 26 + (letter.charCodeAt(0) - 64)
    }
    return index - 1
  }
  const startCol = columnIndex(match[1])
  const startRow = Number(match[2]) - 1
  const endCol = match[3] ? columnIndex(match[3]) : startCol
  const endRow = match[4] ? Number(match[4]) - 1 : startRow
  if (startCol < 0 || startRow < 0 || endCol < startCol || endRow < startRow) return preview
  const rows = preview.rows.slice(startRow, endRow + 1).map((row) => row.slice(startCol, endCol + 1))
  if (rows.length === 0 || rows.every((row) => row.length === 0)) return preview
  const alignments = preview.alignments.slice(startCol, endCol + 1)
  while (alignments.length < rows[0].length) alignments.push('none')
  return {
    ...preview,
    rows,
    alignments,
    range,
    totalRows: rows.length,
    totalColumns: rows[0].length,
  }
}
