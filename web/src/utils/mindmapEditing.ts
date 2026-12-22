export type MindMapNodeKind = 'heading' | 'listItem'
export type MindMapChildKind = 'heading' | 'listItem'

export interface MindMapNodeSource {
  kind: MindMapNodeKind
  startLine: number
  /** Exclusive line boundary of this node's section/subtree. */
  endLine: number
  /** Heading level (1–6) for headings; undefined for list items. */
  level?: number
  /** Source prefix to keep when replacing the node's text. */
  prefix: string
  /** Raw inline Markdown text (without the heading/list marker). */
  text: string
  /** ATX closing-hash suffix to keep when replacing the node's text. */
  suffix: string
  /** Leading indentation for a nested child list item. */
  childIndent?: string
}

type MindMapNodePayload = Record<string, unknown> | undefined


export interface MarkdownHeadingTokenLike {
  type?: unknown
  tag?: unknown
  map?: unknown
}

/**
 * Compute each heading's section end from markdown-it heading tokens. Using
 * the token maps handles Setext headings and headings inside fenced code that
 * a line scanner could misread.
 */
export const getHeadingSectionEnds = (
  tokens: MarkdownHeadingTokenLike[],
  lineCount: number
): Map<number, number> => {
  const headings: Array<{ line: number; level: number }> = []
  for (const token of tokens) {
    if (token.type !== 'heading_open' || !Array.isArray(token.map)) continue
    const tag = typeof token.tag === 'string' ? /^h([1-6])$/.exec(token.tag) : null
    const line = Number(token.map[0])
    if (!tag || !Number.isInteger(line)) continue
    headings.push({ line, level: Number(tag[1]) })
  }
  const ends = new Map<number, number>()
  for (let index = 0; index < headings.length; index += 1) {
    let end = lineCount
    for (let next = index + 1; next < headings.length; next += 1) {
      if (headings[next].level <= headings[index].level) {
        end = headings[next].line
        break
      }
    }
    ends.set(headings[index].line, end)
  }
  return ends
}

const parseRange = (value: unknown): [number, number] | null => {
  if (typeof value !== 'string') return null
  const match = /^(\d+),(\d+)$/.exec(value.trim())
  if (!match) return null
  const start = Number(match[1])
  const end = Number(match[2])
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) return null
  return [start, end]
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/
const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+|$)/

/** Find the next heading that closes this section, ignoring fenced code. */
const findHeadingSectionEnd = (lines: string[], startLine: number, level: number): number => {
  let fenceChar = ''
  let fenceLength = 0
  for (let index = startLine + 1; index < lines.length; index += 1) {
    const line = lines[index]
    const fence = FENCE_RE.exec(line)
    if (fenceChar) {
      if (fence && fence[1][0] === fenceChar && fence[1].length >= fenceLength) {
        fenceChar = ''
        fenceLength = 0
      }
      continue
    }
    if (fence) {
      fenceChar = fence[1][0]
      fenceLength = fence[1].length
      continue
    }
    const heading = HEADING_RE.exec(line)
    if (heading && heading[1].length <= level) return index
  }
  return lines.length
}

/**
 * Resolve the source location for a Markmap node that came from a heading or
 * list item. The sourceLines transform plugin stores "start,end" in
 * payload.lines. Other node types (tables, code blocks, images, synthetic
 * roots) are intentionally not editable here.
 */
export const getMindMapNodeSource = (
  content: string,
  payload: MindMapNodePayload,
  headingSectionEnds?: Map<number, number>
): MindMapNodeSource | null => {
  if (!payload || typeof payload !== 'object') return null
  const range = parseRange(payload.lines)
  if (!range) return null
  const tag = typeof payload.tag === 'string' ? payload.tag : ''
  const lines = content.split('\n')
  const [startLine, rangeEnd] = range
  if (startLine >= lines.length) return null
  const line = lines[startLine]

  const headingTag = /^h([1-6])$/.exec(tag)
  if (headingTag) {
    const level = Number(headingTag[1])
    const match = /^( {0,3}#{1,6})([ \t]+)(.*)$/.exec(line)
    if (!match || match[1].trim().length !== level) return null
    let text = match[3]
    let suffix = ''
    const closing = /(?:[ \t]+#+[ \t]*)$/.exec(text)
    if (closing && closing.index > 0) {
      suffix = closing[0]
      text = text.slice(0, closing.index)
    }
    return {
      kind: 'heading',
      startLine,
      endLine: headingSectionEnds?.get(startLine) ?? findHeadingSectionEnd(lines, startLine, level),
      level,
      prefix: match[1] + match[2],
      text,
      suffix,
    }
  }

  if (tag === 'li') {
    const match = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)(.*)$/.exec(line)
    if (!match) return null
    return {
      kind: 'listItem',
      startLine,
      endLine: Math.min(rangeEnd, lines.length),
      prefix: match[1] + match[2] + match[3],
      text: match[4],
      suffix: '',
      childIndent: match[1] + ' '.repeat(match[2].length + match[3].length),
    }
  }

  return null
}

const normalizeNewText = (value: string): string | null => {
  const text = value.trim()
  return text && !/[\r\n]/.test(text) ? text : null
}

/** Replace the editable text of a heading or list item, keeping its marker. */
export const replaceMindMapNodeText = (
  content: string,
  source: MindMapNodeSource,
  value: string
): string | null => {
  const text = normalizeNewText(value)
  if (text === null) return null
  const lines = content.split('\n')
  if (source.startLine >= lines.length) return null
  lines[source.startLine] = source.prefix + text + source.suffix
  return lines.join('\n')
}

const trimTrailingBlankLines = (lines: string[], index: number): number => {
  let next = Math.min(index, lines.length)
  while (next > 0 && lines[next - 1].trim() === '') next -= 1
  return next
}

const insertHeadingBlock = (lines: string[], index: number, line: string): string => {
  const before = lines.slice(0, index)
  const after = lines.slice(index)
  if (before.length > 0 && before[before.length - 1].trim() !== '') before.push('')
  const inserted = [...before, line]
  if (after.length > 0 && after[0].trim() !== '') inserted.push('')
  return [...inserted, ...after].join('\n')
}

/**
 * Add a child node. List items get an indented `-` child item. A heading can
 * either get a nested heading (level + 1) or a list child at the end of its
 * section (used when adding a heading would make Markmap hide sibling lists).
 */
export const addMindMapChild = (
  content: string,
  source: MindMapNodeSource,
  value: string,
  childKind: MindMapChildKind = 'heading'
): string | null => {
  const text = normalizeNewText(value)
  if (text === null) return null
  const lines = content.split('\n')
  if (source.kind === 'listItem') {
    if (!source.childIndent) return null
    const insertAt = trimTrailingBlankLines(lines, source.endLine)
    lines.splice(insertAt, 0, `${source.childIndent}- ${text}`)
    return lines.join('\n')
  }
  if (!source.level || source.level >= 6) return null
  const insertAt = trimTrailingBlankLines(lines, source.endLine)
  if (childKind === 'heading') {
    return insertHeadingBlock(lines, insertAt, `${'#'.repeat(source.level + 1)} ${text}`)
  }
  lines.splice(insertAt, 0, `- ${text}`)
  return lines.join('\n')
}

/** Delete this node and its descendants by removing its full source range. */
export const deleteMindMapNode = (content: string, source: MindMapNodeSource): string => {
  const lines = content.split('\n')
  const start = Math.max(0, Math.min(source.startLine, lines.length))
  const end = Math.max(start + 1, Math.min(source.endLine, lines.length))
  lines.splice(start, end - start)
  return lines.join('\n')
}
