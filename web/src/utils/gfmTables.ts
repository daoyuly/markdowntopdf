import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type { Root } from 'mdast'

/** GFM only supports column-level alignment. */
export type GfmTableAlignment = 'left' | 'center' | 'right' | 'none'

export interface GfmTable {
  /** Toolbar sessions start in the compact editor. */
  compact?: boolean
  /** Zero-width insertion has no original cell text to compare on save. */
  insertionSnapshot?: string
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

const GFM_DELIMITER_CELL = /^:?-+:?$/

/**
 * Find the first pipe that separates table cells. Escaped pipes and pipes in
 * inline code spans are content, matching the GFM table parser.
 */
const findFirstGfmSeparator = (line: string): number => {
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index]
    if (ch === '\\') {
      index += 1
      continue
    }
    if (ch === '`') {
      let run = 1
      while (line[index + run] === '`') run += 1
      const marker = '`'.repeat(run)
      const close = line.indexOf(marker, index + run)
      if (close !== -1) {
        index = close + run - 1
        continue
      }
      index += run - 1
      continue
    }
    if (ch === '|') return index
  }
  return -1
}

const withoutTrailingCr = (line: string): string =>
  line.endsWith('\r') ? line.slice(0, -1) : line

const isGfmDelimiterRow = (line: string): boolean => {
  if (!line.includes('|')) return false
  const cells = splitGfmRow(line)
  return cells.length > 0 && cells.every((cell) => GFM_DELIMITER_CELL.test(cell))
}

/**
 * GFM rejects a table when its delimiter row has fewer cells than the header.
 * A common copy/paste shape glues the sentence that introduces the table to
 * the header, e.g.:
 *
 *   方案说明 | 异常 | 丢失的数据 | 恢复机制
 *   | --- | --- | --- |
 *   | 重启 | 结果 | 任务表 |
 *
 * The first non-pipe cell is the introducing sentence, not a table column.
 * Split it onto its own line by replacing the last whitespace before the
 * header's first pipe with a newline. The replacement is exactly one-for-one
 * characters, so every source offset (and the GFM table editing flow) stays
 * valid without changing the Markdown the user owns. Only this unambiguous
 * extra-leading-cell shape is changed; valid tables and code fences are left
 * byte-for-byte untouched.
 */
export const normalizeGfmTableLeadIns = (markdown: string): string => {
  if (!markdown.includes('|')) return markdown
  const lines = markdown.split('\n')
  if (lines.length < 2) return markdown

  const fenced = new Array<boolean>(lines.length).fill(false)
  let fence: { char: string; length: number } | null = null
  for (let index = 0; index < lines.length; index += 1) {
    const text = withoutTrailingCr(lines[index])
    const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(text)
    if (fence) {
      fenced[index] = true
      if (
        match &&
        match[2][0] === fence.char &&
        match[2].length >= fence.length &&
        match[3].trim() === ''
      ) {
        fence = null
      }
      continue
    }
    if (match && !(match[2][0] === '`' && match[3].includes('`'))) {
      fenced[index] = true
      fence = { char: match[2][0], length: match[2].length }
    }
  }

  for (let index = 1; index < lines.length; index += 1) {
    if (fenced[index] || fenced[index - 1]) continue
    const delimiterText = withoutTrailingCr(lines[index])
    if (!isGfmDelimiterRow(delimiterText)) continue
    const headerText = withoutTrailingCr(lines[index - 1])
    if (!headerText.trim() || /^ {0,3}(?:>|#{1,6}(?:\s|$)|(?:[-+*]|\d+[.)])\s)/.test(headerText)) {
      continue
    }
    if (/^(?: {4}|\t)/.test(headerText) || /^(?: {4}|\t)/.test(delimiterText)) continue
    if (headerText.trimStart().startsWith('|')) continue

    const delimiterCells = splitGfmRow(delimiterText)
    const headerCells = splitGfmRow(headerText)
    if (headerCells.length !== delimiterCells.length + 1 || !headerCells[0].trim()) {
      continue
    }

    const boundary = findFirstGfmSeparator(headerText)
    if (boundary <= 0 || !/[ \t]/.test(headerText[boundary - 1])) continue
    lines[index - 1] =
      headerText.slice(0, boundary - 1) +
      '\n' +
      headerText.slice(boundary) +
      (lines[index - 1].endsWith('\r') ? '\r' : '')
  }

  return lines.join('\n')
}

/** Locate GFM tables outside fenced code blocks using the same parser as the preview. */
export const findGfmTables = (markdown: string): GfmTable[] => {
  const parseable = normalizeGfmTableLeadIns(markdown)
  if (!parseable.includes('|')) return []
  let tree: Root
  try {
    tree = unified().use(remarkParse).use(remarkGfm).parse(parseable) as Root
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
        const rawRow = parseable.slice(rowStart, rowEnd)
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

/** Select the table under the caret, otherwise insert a new block at the caret. */
export const createTableSession = (
  content: string,
  offset: number
): GfmTable & { source: string } => {
  const start = Math.max(0, Math.min(offset, content.length))
  const found = findGfmTables(content).find((table) => table.start <= start && start <= table.end)
  if (found) return { ...found, compact: true, source: content.slice(found.start, found.end) }
  return {
    start,
    end: start,
    compact: true,
    insertionSnapshot: content,
    source: '',
    rows: Array.from({ length: 4 }, () => ['', '', '']),
    alignments: ['none', 'none', 'none'],
  }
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
  if (table.insertionSnapshot !== undefined) {
    if (markdown !== table.insertionSnapshot || table.start !== table.end) return null
    const before = markdown.slice(0, table.start)
    const after = markdown.slice(table.start)
    const nl = markdown.includes('\r\n') ? '\r\n' : '\n'
    const prefix = !before || before.endsWith(nl + nl) ? '' : before.endsWith(nl) ? nl : nl + nl
    const suffix = after.startsWith(nl + nl) ? '' : after.startsWith(nl) ? nl : nl + nl
    const block = buildGfmTable(nextRows, nextAlignments).replace(/\n/g, nl)
    return before + prefix + block + suffix + after
  }
  if (table.start < 0 || table.end > markdown.length || table.start >= table.end) return null
  const source = markdown.slice(table.start, table.end)
  const width = Math.max(nextAlignments.length, ...nextRows.map((row) => row.length), 1)
  const rows = normalizeRows(nextRows, width)
  const alignments = normalizeAlignments(nextAlignments, width)

  if (width === table.alignments.length && rowsEqual(rows, normalizeRows(table.rows, width)) && alignmentsEqual(alignments, normalizeAlignments(table.alignments, width))) {
    return markdown
  }

  let nextTable: string
  const sourceLines = source.split(/\r?\n/)
  if (width === table.alignments.length && table.rows.length === rows.length && sourceLines.length === rows.length + 1) {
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
