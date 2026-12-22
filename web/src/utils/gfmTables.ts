import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type { Root } from 'mdast'

/** GFM only supports column-level alignment. */
export type GfmTableAlignment = 'left' | 'center' | 'right' | 'none'

export interface GfmTable {
  /** Offsets of the whole table in the Markdown source (end excludes trailing newline). */
  start: number
  end: number
  /** Header row first, then body rows. Cells are raw inline Markdown, trimmed. */
  rows: string[][]
  alignments: GfmTableAlignment[]
}

type PositionedNode = {
  type?: string
  align?: Array<'left' | 'center' | 'right' | null>
  children?: PositionedNode[]
  position?: {
    start?: { offset?: number }
    end?: { offset?: number }
  }
}

const toAlignment = (value: unknown): GfmTableAlignment =>
  value === 'left' || value === 'center' || value === 'right' ? value : 'none'

/**
 * Split one GFM table row into raw cell strings. Pipes escaped with a
 * backslash and pipes inside inline code spans are content, not separators.
 * Cell text is trimmed but otherwise kept byte-for-byte (inline Markdown is
 * deliberately not interpreted).
 */
export const splitGfmRow = (line: string): string[] => {
  const text = line.trim()
  if (!text) return []

  const cells: string[] = []
  let current = ''
  let i = 0

  const startsWithPipe = text[0] === '|'
  if (startsWithPipe) i = 1

  const push = () => {
    cells.push(current.trim())
    current = ''
  }

  for (; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      current += ch + text[i + 1]
      i += 1
      continue
    }
    if (ch === '`') {
      let run = 1
      while (text[i + run] === '`') run += 1
      const marker = '`'.repeat(run)
      const close = text.indexOf(marker, i + run)
      if (close !== -1) {
        current += text.slice(i, close + run)
        i = close + run - 1
        continue
      }
      current += marker
      i += run - 1
      continue
    }
    if (ch === '|') {
      push()
      continue
    }
    current += ch
  }
  push()

  // The optional trailing pipe creates a final empty entry; the leading pipe
  // was already skipped above. Do not touch a genuinely empty first cell.
  if (text.endsWith('|') && cells.length > 0 && cells[cells.length - 1] === '') {
    cells.pop()
  }
  return cells
}

export const buildGfmDelimiter = (alignments: GfmTableAlignment[]): string =>
  `| ${alignments
    .map((alignment) => {
      if (alignment === 'center') return ':---:'
      if (alignment === 'right') return '---:'
      if (alignment === 'left') return ':---'
      return '---'
    })
    .join(' | ')} |`

/**
 * Encode a sheet cell value as GFM inline Markdown. The value is treated as
 * inline Markdown (so users can type **bold**), but a literal pipe must not
 * create a new column and a raw newline cannot live inside a GFM row.
 */
export const escapeGfmCell = (value: string): string => {
  const withBreaks = value.replace(/\r\n|\r|\n/g, '<br>')
  let out = ''
  let backslashes = 0
  for (const ch of withBreaks) {
    if (ch === '\\') {
      backslashes += 1
      out += ch
      continue
    }
    if (ch === '|' && backslashes % 2 === 0) {
      out += '\\|'
    } else {
      out += ch
    }
    backslashes = 0
  }
  return out
}

const serializeGfmRow = (cells: string[]): string =>
  `| ${cells.map(escapeGfmCell).join(' | ')} |`

const normalizeRows = (rows: string[][], width: number): string[][] =>
  rows.map((row) => {
    const next = row.slice(0, width)
    while (next.length < width) next.push('')
    return next.map((cell) => cell.trim())
  })

const rowsEqual = (a: string[][], b: string[][]): boolean =>
  a.length === b.length && a.every((row, index) => row.every((cell, col) => cell === b[index][col]))

const alignmentsEqual = (a: GfmTableAlignment[], b: GfmTableAlignment[]): boolean =>
  a.length === b.length && a.every((value, index) => value === b[index])

/** Build a new GFM table from a header+body matrix. */
export const buildGfmTable = (inputRows: string[][], alignments: GfmTableAlignment[]): string => {
  if (inputRows.length === 0) return ''
  const width = Math.max(alignments.length, ...inputRows.map((row) => row.length))
  if (width === 0) return ''
  const rows = normalizeRows(inputRows, width)
  const normalizedAlignments = normalizeAlignments(alignments, width)
  const lines = [serializeGfmRow(rows[0]), buildGfmDelimiter(normalizedAlignments)]
  for (let index = 1; index < rows.length; index += 1) {
    lines.push(serializeGfmRow(rows[index]))
  }
  return lines.join('\n')
}

const normalizeAlignments = (
  alignments: GfmTableAlignment[],
  width: number
): GfmTableAlignment[] => {
  const next = alignments.slice(0, width).map(toAlignment)
  while (next.length < width) next.push('none')
  return next
}

/** Locate GFM tables outside fenced code blocks using the same parser as the preview. */
export const findGfmTables = (markdown: string): GfmTable[] => {
  if (!markdown.includes('|')) return []
  let tree: Root
  try {
    tree = unified().use(remarkParse).use(remarkGfm).parse(markdown) as Root
  } catch {
    return []
  }

  const tables: GfmTable[] = []
  const visit = (node: PositionedNode) => {
    if (node.type === 'table' && node.children && node.position?.start?.offset !== undefined && node.position?.end?.offset !== undefined) {
      const start = node.position.start.offset
      const end = node.position.end.offset
      const rawRows: string[][] = []

      for (const row of node.children) {
        const rowStart = row.position?.start?.offset
        const rowEnd = row.position?.end?.offset
        if (rowStart === undefined || rowEnd === undefined) continue
        const rawRow = markdown.slice(rowStart, rowEnd)
        const firstLine = rawRow.split(/\r?\n/, 1)[0] ?? ''
        rawRows.push(splitGfmRow(firstLine))
      }

      const alignments = normalizeAlignments(
        (node.align ?? []).map(toAlignment),
        Math.max(node.align?.length ?? 0, rawRows[0]?.length ?? 0)
      )
      const width = alignments.length
      if (rawRows.length > 0 && width > 0) {
        tables.push({
          start,
          end,
          rows: normalizeRows(rawRows, width),
          alignments,
        })
      }
    }
    node.children?.forEach(visit)
  }
  visit(tree as unknown as PositionedNode)
  return tables
}

/**
 * Apply edited values and column alignments back to exactly one GFM table.
 * Unchanged header/delimiter/body lines stay byte-for-byte identical; cells in
 * changed rows are regenerated with safe escaping. Returns null when the table
 * cannot be located at its old offset any more.
 */
export const replaceGfmTable = (
  markdown: string,
  table: GfmTable,
  nextRows: string[][],
  nextAlignments: GfmTableAlignment[]
): string | null => {
  if (table.start < 0 || table.end > markdown.length || table.start >= table.end) return null
  const source = markdown.slice(table.start, table.end)
  const width = Math.max(nextAlignments.length, ...nextRows.map((row) => row.length), 1)
  const rows = normalizeRows(nextRows, width)
  const alignments = normalizeAlignments(nextAlignments, width)

  if (rowsEqual(rows, normalizeRows(table.rows, width)) && alignmentsEqual(alignments, normalizeAlignments(table.alignments, width))) {
    return markdown
  }

  let nextTable: string
  const sourceLines = source.split(/\r?\n/)
  if (table.rows.length === rows.length && sourceLines.length === rows.length + 1) {
    const lines: string[] = []
    lines.push(rowsEqual([rows[0]], [table.rows[0]]) ? sourceLines[0] : serializeGfmRow(rows[0]))
    lines.push(
      alignmentsEqual(alignments, normalizeAlignments(table.alignments, width))
        ? sourceLines[1]
        : buildGfmDelimiter(alignments)
    )
    for (let index = 1; index < rows.length; index += 1) {
      const changed = !rowsEqual([rows[index]], [table.rows[index]])
      lines.push(changed ? serializeGfmRow(rows[index]) : sourceLines[index + 1])
    }
    nextTable = lines.join('\n')
  } else {
    nextTable = buildGfmTable(rows, alignments)
  }

  return markdown.slice(0, table.start) + nextTable + markdown.slice(table.end)
}
