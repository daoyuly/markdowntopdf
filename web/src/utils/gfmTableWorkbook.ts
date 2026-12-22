import type { IWorkbookData } from '@univerjs/core'
import type { GfmTableAlignment } from './gfmTables'

const ALIGNMENT_STYLES: Record<Exclude<GfmTableAlignment, 'none'>, string> = {
  left: 'mdp-gfm-align-left',
  center: 'mdp-gfm-align-center',
  right: 'mdp-gfm-align-right',
}

const HORIZONTAL_ALIGN: Record<Exclude<GfmTableAlignment, 'none'>, number> = {
  left: 1,
  center: 2,
  right: 3,
}

/**
 * Build a throw-away single-sheet workbook used to edit one GFM table.
 * Univer snapshots are plain JSON, so this lives outside the lazy Univer
 * chunk and can be unit-tested without a DOM.
 */
export const buildGfmTableWorkbook = (
  rows: string[][],
  alignments: GfmTableAlignment[]
): IWorkbookData => {
  const width = Math.max(alignments.length, ...rows.map((row) => row.length), 1)
  const rowCount = Math.max(rows.length + 20, 50)
  const columnCount = Math.max(width + 5, 10)
  const sheetId = 'sheet-1'
  const cellData: Record<number, Record<number, Record<string, unknown>>> = {}
  const styles: Record<string, unknown> = {}

  for (const [alignment, id] of Object.entries(ALIGNMENT_STYLES)) {
    styles[id] = { ht: HORIZONTAL_ALIGN[alignment as Exclude<GfmTableAlignment, 'none'>] }
  }

  rows.forEach((row, rowIndex) => {
    cellData[rowIndex] = {}
    for (let column = 0; column < width; column += 1) {
      const alignment = alignments[column] ?? 'none'
      const cell: Record<string, unknown> = {
        // CellValueType.STRING: keep text such as leading zeroes and Markdown
        // markers intact. The user can still type numbers or formulas later.
        v: row[column] ?? '',
        t: 1,
      }
      if (alignment !== 'none') cell.s = ALIGNMENT_STYLES[alignment]
      cellData[rowIndex][column] = cell
    }
  })

  return {
    id: `gfm-edit-${Date.now().toString(36)}`,
    name: 'Markdown table',
    appVersion: '1.0.0',
    locale: 'enUS',
    styles: styles as IWorkbookData['styles'],
    sheetOrder: [sheetId],
    sheets: {
      [sheetId]: {
        id: sheetId,
        name: 'Table',
        cellData: cellData as unknown as IWorkbookData['sheets'][string]['cellData'],
        rowCount,
        columnCount,
        mergeData: [],
        rowData: {},
        columnData: {},
        showGridlines: 1,
      },
    },
  } as unknown as IWorkbookData
}

/** Remove trailing empty rows/columns that Univer's data range can include. */
export const trimGfmTableData = (
  rows: string[][],
  alignments: GfmTableAlignment[]
): { rows: string[][]; alignments: GfmTableAlignment[] } => {
  const nextRows = rows.map((row) => row.map((cell) => cell ?? ''))
  let rowCount = nextRows.length
  while (rowCount > 1 && nextRows[rowCount - 1].every((cell) => cell.trim() === '')) {
    rowCount -= 1
  }
  nextRows.length = Math.max(1, rowCount)

  let width = 0
  for (const row of nextRows) {
    for (let column = row.length - 1; column >= 0; column -= 1) {
      if (row[column].trim() !== '') {
        width = Math.max(width, column + 1)
        break
      }
    }
  }
  if (width === 0) {
    width = Math.max(alignments.length, 1)
  }
  const trimmedRows = nextRows.map((row) => {
    const next = row.slice(0, width)
    while (next.length < width) next.push('')
    return next
  })
  const nextAlignments = alignments.slice(0, width)
  while (nextAlignments.length < width) nextAlignments.push('none')
  return { rows: trimmedRows, alignments: nextAlignments }
}
