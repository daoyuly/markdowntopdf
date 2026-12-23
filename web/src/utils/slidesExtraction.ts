/**
 * Deterministic Markdown → slides extraction.
 *
 * The presentation mode is intentionally local and predictable: there is no
 * AI summarisation step. Content is taken from the document itself, using:
 *
 *   1. explicit slide separators (top-level thematic breaks such as `---`), or
 *   2. the document's dominant heading level, with all headings at or above
 *      that level starting a new slide, or
 *   3. block-level grouping when the document has no headings at all.
 *
 * Reference definitions (notably the base64 data URLs added by drawing and
 * image-paste) are lifted out before extraction so their huge payloads never
 * influence slide boundaries or size estimates. The caller appends them to
 * each slide's rendered Markdown so references on any slide still resolve.
 */

export type SlideDeckSource = 'separators' | 'headings' | 'blocks' | 'empty'
export type SlideLayout = 'content' | 'cover'

export interface Slide {
  id: string
  /** Plain-text title from a leading heading; empty when the chunk has none. */
  title: string
  /** Markdown content rendered for the slide (without global definitions). */
  content: string
  /** Heading level of the slide title, or null for heading-less content. */
  level: number | null
  /** True for slides produced by splitting one long heading section. */
  continued: boolean
  /** A standalone H1 is rendered as a centred cover slide. */
  layout: SlideLayout
}

export interface SlideDeck {
  slides: Slide[]
  /** Reference definitions collected from the whole document. */
  definitions: string
  source: SlideDeckSource
}

/** Approximate non-whitespace characters allowed in one slide body. */
export const SLIDE_TEXT_BUDGET = 600

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/
const ATX_HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/
const THEMATIC_BREAK_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const SLIDE_COMMENT_RE = /^\s*<!--\s*slide\s*-->\s*$/i
const REFERENCE_DEFINITION_RE = /^ {0,3}\[([^\]\n]+)\]:[ \t]*\S.*$/

interface Fence {
  char: string
  length: number
}

const fenceAt = (line: string): Fence | null => {
  const match = FENCE_OPEN_RE.exec(line)
  if (!match) return null
  // A backtick fence's info string may not contain a backtick (CommonMark).
  if (match[1][0] === '`' && match[2].includes('`')) return null
  return { char: match[1][0], length: match[1].length }
}

const closesFence = (line: string, fence: Fence): boolean => {
  const match = FENCE_CLOSE_RE.exec(line)
  return Boolean(match && match[1][0] === fence.char && match[1].length >= fence.length)
}

/** Mark fenced-code lines (including the fences) so scanners skip them. */
const fenceMask = (lines: string[]): boolean[] => {
  const mask = new Array<boolean>(lines.length).fill(false)
  let fence: Fence | null = null
  for (let i = 0; i < lines.length; i += 1) {
    if (fence) {
      mask[i] = true
      if (closesFence(lines[i], fence)) fence = null
      continue
    }
    const opened = fenceAt(lines[i])
    if (opened) {
      fence = opened
      mask[i] = true
    }
  }
  return mask
}

interface Heading {
  line: number
  level: number
  text: string
}

const stripClosingHashes = (text: string): string => text.replace(/[ \t]+#+[ \t]*$/, '').trim()

/** Inline Markdown stripped for accessible slide labels. */
export const headingPlainText = (text: string): string =>
  text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const collectHeadings = (lines: string[], mask: boolean[]): Heading[] => {
  const headings: Heading[] = []
  for (let line = 0; line < lines.length; line += 1) {
    if (mask[line]) continue
    const match = ATX_HEADING_RE.exec(lines[line])
    if (!match) continue
    const text = stripClosingHashes(match[2] ?? '')
    headings.push({ line, level: match[1].length, text })
  }
  return headings
}

const splitByExplicitSeparators = (
  body: string
): { chunks: string[]; separatorCount: number; commentSeparator: boolean } => {
  const lines = body.split('\n')
  const mask = fenceMask(lines)
  const chunks: string[] = []
  let current: string[] = []
  let separatorCount = 0
  let commentSeparator = false
  for (let i = 0; i < lines.length; i += 1) {
    const isComment = !mask[i] && SLIDE_COMMENT_RE.test(lines[i])
    if (!mask[i] && (THEMATIC_BREAK_RE.test(lines[i]) || isComment)) {
      chunks.push(current.join('\n').trim())
      current = []
      separatorCount += 1
      if (isComment) commentSeparator = true
    } else {
      current.push(lines[i])
    }
  }
  chunks.push(current.join('\n').trim())
  return { chunks: chunks.filter(Boolean), separatorCount, commentSeparator }
}

/**
 * Use the deepest heading level that occurs more than once. Frequency alone
 * under-splits documents with several sections where one section has multiple
 * subsection headings: e.g. three H1 chapters with two H2s in one chapter
 * would choose H1 and merge both H2 slides into a single page.
 *
 * The deepest *repeated* level keeps every sibling subsection as its own
 * slide. If no level repeats, use the deepest heading so a short
 * `# Deck` + `## Section` document still yields two slides.
 */
const chooseSlideLevel = (headings: Heading[]): number => {
  const counts = new Map<number, number>()
  for (const heading of headings) counts.set(heading.level, (counts.get(heading.level) ?? 0) + 1)
  let repeatedLevel: number | null = null
  for (let candidate = 1; candidate <= 6; candidate += 1) {
    if ((counts.get(candidate) ?? 0) > 1) {
      repeatedLevel = candidate
    }
  }
  if (repeatedLevel !== null) return repeatedLevel
  return Math.max(...headings.map((heading) => heading.level))
}

/**
 * Split a Markdown body into top-level blocks. Blank lines delimit blocks;
 * a fenced code block is kept whole (and its blank lines do not split it).
 * A heading or fence-start line can also start a new block without a blank
 * line, which matches the way Markdown block structure often looks in notes.
 */
export const splitMarkdownBlocks = (markdown: string): string[] => {
  const lines = markdown.split('\n')
  const blocks: string[] = []
  let current: string[] = []
  let fence: Fence | null = null
  const flush = () => {
    if (current.length > 0) {
      const block = current.join('\n').trim()
      if (block) blocks.push(block)
      current = []
    }
  }

  for (const line of lines) {
    if (fence) {
      current.push(line)
      if (closesFence(line, fence)) fence = null
      continue
    }
    const opened = fenceAt(line)
    if (opened) {
      flush()
      current.push(line)
      fence = opened
      continue
    }
    if (line.trim() === '') {
      flush()
      continue
    }
    if (ATX_HEADING_RE.test(line) && current.length > 0) flush()
    current.push(line)
  }
  flush()
  return blocks
}

/** Visible-ish character count used only to decide when a slide is too dense. */
export const estimateSlideLoad = (markdown: string): number =>
  markdown.replace(/\s+/g, '').length

const splitLongBody = (body: string): string[] | null => {
  if (estimateSlideLoad(body) <= SLIDE_TEXT_BUDGET) return null
  const blocks = splitMarkdownBlocks(body)
  if (blocks.length <= 1) return null
  const groups: string[][] = []
  let current: string[] = []
  let load = 0
  for (const block of blocks) {
    const weight = estimateSlideLoad(block)
    if (current.length > 0 && load + weight > SLIDE_TEXT_BUDGET) {
      groups.push(current)
      current = []
      load = 0
    }
    current.push(block)
    load += weight
  }
  if (current.length > 0) groups.push(current)
  return groups.length > 1 ? groups.map((group) => group.join('\n\n')) : null
}

const makeSlidesFromChunks = (chunks: string[]): Slide[] => {
  const slides: Slide[] = []
  for (const chunk of chunks) {
    const lines = chunk.split('\n')
    let headingIndex = 0
    while (headingIndex < lines.length && lines[headingIndex].trim() === '') headingIndex += 1
    const headingMatch = ATX_HEADING_RE.exec(lines[headingIndex] ?? '')
    let title = ''
    let level: number | null = null
    let headingLine = ''
    let body = chunk
    if (headingMatch) {
      title = headingPlainText(stripClosingHashes(headingMatch[2] ?? ''))
      level = headingMatch[1].length
      headingLine = lines[headingIndex]
      body = lines.slice(headingIndex + 1).join('\n').trim()
    }
    const parts = splitLongBody(body)
    if (!parts) {
      slides.push({
        id: `slide-${slides.length + 1}`,
        title,
        content: chunk.trim(),
        level,
        continued: false,
        layout: 'content',
      })
      continue
    }
    parts.forEach((part, index) => {
      const content = headingLine
        ? `${headingLine}\n\n${part}`.trim()
        : part
      slides.push({
        id: `slide-${slides.length + 1}`,
        title,
        content,
        level,
        continued: index > 0,
        layout: 'content',
      })
    })
  }
  return slides
}

const splitByBlocks = (body: string): Slide[] => {
  const blocks = splitMarkdownBlocks(body)
  const groups: string[][] = []
  let current: string[] = []
  let load = 0
  for (const block of blocks) {
    const weight = estimateSlideLoad(block)
    if (current.length > 0 && load + weight > SLIDE_TEXT_BUDGET) {
      groups.push(current)
      current = []
      load = 0
    }
    current.push(block)
    load += weight
  }
  if (current.length > 0) groups.push(current)
  return groups.map((group, index) => ({
    id: `slide-${index + 1}`,
    title: '',
    content: group.join('\n\n'),
    level: null,
    continued: false,
    layout: 'content',
  }))
}

/** In heading-driven pagination, an H1 is standalone; its following text moves to the next slide. */
const splitH1Chunks = (chunks: string[]): string[] => {
  const next: string[] = []
  for (const chunk of chunks) {
    const lines = chunk.split('\n')
    const headingMatch = ATX_HEADING_RE.exec(lines[0] ?? '')
    if (!headingMatch || headingMatch[1].length !== 1) {
      next.push(chunk)
      continue
    }
    const rest = lines.slice(1).join('\n').trim()
    next.push(lines[0].trim())
    if (rest) next.push(rest)
  }
  return next
}

/** A slide whose complete content is one H1 is a title/cover page. */
const markCoverSlides = (slides: Slide[]): Slide[] =>
  slides.map((slide) => ({
    ...slide,
    layout:
      slide.level === 1 && !slide.content.trim().includes('\n') ? 'cover' : 'content',
  }))

/**
 * Pull one-line reference definitions out of Markdown (while respecting code
 * fences). One-line definitions cover links, footnotes, drawings and pasted
 * images, whose destinations are data URLs.
 */
export const extractReferenceDefinitions = (
  markdown: string
): { body: string; definitions: string } => {
  const lines = markdown.split('\n')
  const mask = fenceMask(lines)
  const bodyLines: string[] = []
  const definitions: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    if (!mask[i] && REFERENCE_DEFINITION_RE.test(lines[i])) {
      definitions.push(lines[i].trim())
    } else {
      bodyLines.push(lines[i])
    }
  }
  return {
    body: bodyLines.join('\n').trim(),
    definitions: definitions.join('\n'),
  }
}

/**
 * Attach only the reference definitions this slide actually mentions. A
 * document can contain multi-megabyte base64 drawing/paste definitions, so
 * blindly appending all of them to every slide would make each transition
 * re-parse the entire image library. Checking for the bracketed label covers
 * full, collapsed and shortcut references (plus footnotes) conservatively.
 */
export const withSlideDefinitions = (slide: Slide, definitions: string): string => {
  if (!definitions) return slide.content
  const haystack = slide.content.toLowerCase()
  const used = definitions.split('\n').filter((line) => {
    const match = /^ {0,3}\[([^\]]+)\]:/.exec(line)
    if (!match) return false
    const label = match[1].replace(/\s+/g, ' ').trim().toLowerCase()
    return label.length > 0 && haystack.includes(`[${label}]`)
  })
  return used.length > 0 ? `${slide.content}\n\n${used.join('\n')}` : slide.content
}

export const extractSlides = (markdown: string): SlideDeck => {
  if (!markdown.trim()) {
    return { slides: [], definitions: '', source: 'empty' }
  }

  const { body, definitions } = extractReferenceDefinitions(markdown)
  if (!body.trim()) {
    return { slides: [], definitions, source: 'empty' }
  }

  const lines = body.split('\n')
  const mask = fenceMask(lines)
  const headings = collectHeadings(lines, mask)
  const separatorResult = splitByExplicitSeparators(body)

  // A single `---` is common as an ordinary horizontal rule in a Markdown
  // document. To avoid turning the default document into three huge slides,
  // multiple thematic breaks (or an explicit <!-- slide --> comment) win;
  // a single break is used only when there are no headings to split by.
  const useExplicitSeparators =
    separatorResult.commentSeparator ||
    separatorResult.separatorCount >= 2 ||
    (headings.length === 0 && separatorResult.separatorCount >= 1)

  if (useExplicitSeparators && separatorResult.chunks.length >= 2) {
    return {
      slides: markCoverSlides(makeSlidesFromChunks(separatorResult.chunks)),
      definitions,
      source: 'separators',
    }
  }

  if (headings.length === 0) {
    return { slides: splitByBlocks(body), definitions, source: 'blocks' }
  }

  const slideLevel = chooseSlideLevel(headings)
  const starts = new Set<number>([0])
  for (const heading of headings) {
    if (heading.level <= slideLevel) starts.add(heading.line)
  }
  const sortedStarts = [...starts].sort((a, b) => a - b)
  const chunks: string[] = []
  for (let i = 0; i < sortedStarts.length; i += 1) {
    const start = sortedStarts[i]
    const end = i + 1 < sortedStarts.length ? sortedStarts[i + 1] : lines.length
    const chunk = lines.slice(start, end).join('\n').trim()
    if (chunk) chunks.push(chunk)
  }

  return {
    slides: markCoverSlides(makeSlidesFromChunks(splitH1Chunks(chunks))),
    definitions,
    source: 'headings',
  }
}
