import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'

const REMOVED_ELEMENTS = 'script,style,noscript,template,iframe,object,embed,link,meta,title,base,svg,canvas,video,audio,source,track,button,select,textarea'
const SEMANTIC_BOLD = new Set(['B', 'STRONG'])
const SEMANTIC_ITALIC = new Set(['I', 'EM'])
const SEMANTIC_STRIKE = new Set(['S', 'STRIKE', 'DEL'])
const HEADINGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6'])
const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BODY', 'CENTER', 'DD', 'DETAILS', 'DIV', 'DL', 'DT',
  'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER',
  'HGROUP', 'HR', 'LI', 'MAIN', 'MENU', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY',
  'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
])

const unwrap = (element: Element) => {
  element.replaceWith(...Array.from(element.childNodes))
}

const hasUnsafeUrl = (value: string): boolean => {
  const normalized = value.replace(/[\u0000-\u0020]+/g, '').toLowerCase()
  return (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('file:') ||
    (normalized.startsWith('data:') && !/^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);/i.test(normalized))
  )
}

/** Remove inert/non-content nodes and dangerous URL attributes before parsing. */
const cleanDocument = (doc: Document) => {
  doc.querySelectorAll(REMOVED_ELEMENTS).forEach((node) => node.remove())

  // GFM task lists need their checkbox inputs; all other inputs are chrome.
  doc.querySelectorAll('input').forEach((input) => {
    if ((input.getAttribute('type') || '').toLowerCase() !== 'checkbox') input.remove()
  })

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT)
  const comments: Node[] = []
  while (walker.nextNode()) comments.push(walker.currentNode)
  comments.forEach((node) => node.parentNode?.removeChild(node))

  doc.querySelectorAll('*').forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      if (/^on/i.test(attribute.name)) element.removeAttribute(attribute.name)
    }
  })

  doc.querySelectorAll('a[href]').forEach((anchor) => {
    const href = anchor.getAttribute('href') || ''
    if (hasUnsafeUrl(href)) anchor.removeAttribute('href')
  })
  doc.querySelectorAll('img[src]').forEach((image) => {
    const src = image.getAttribute('src') || ''
    if (hasUnsafeUrl(src)) image.removeAttribute('src')
  })
}

const parseFontWeight = (value: string): 'bold' | 'normal' | null => {
  const normalized = value.trim().toLowerCase()
  if (normalized === 'bold' || normalized === 'bolder') return 'bold'
  if (normalized === 'normal' || normalized === 'lighter') return 'normal'
  const numeric = Number.parseInt(normalized, 10)
  if (Number.isFinite(numeric)) return numeric >= 600 ? 'bold' : 'normal'
  return null
}

/** Inline CSS emphasis is what Google Docs / Word emit for copied prose. */
const normalizeInlineStyles = (doc: Document) => {
  const elements = Array.from(doc.body.querySelectorAll<HTMLElement>('*'))

  for (const element of elements) {
    if (!element.isConnected) continue
    const tag = element.tagName

    // Google Docs wraps the entire document in <b style="font-weight:normal">.
    // Treating that as bold would make the whole paste bold.
    if (SEMANTIC_BOLD.has(tag) && parseFontWeight(element.style.fontWeight) === 'normal') {
      unwrap(element)
      continue
    }
    if (SEMANTIC_ITALIC.has(tag) && element.style.fontStyle.toLowerCase() === 'normal') {
      unwrap(element)
      continue
    }

    // Emphasis on a block would wrap multiple paragraphs in one emphasis
    // marker. Only propagate inline styles; block semantics come from tags.
    if (BLOCK_TAGS.has(tag) || HEADINGS.has(tag)) continue
    if (SEMANTIC_BOLD.has(tag) || SEMANTIC_ITALIC.has(tag) || SEMANTIC_STRIKE.has(tag)) continue

    const weight = parseFontWeight(element.style.fontWeight)
    const italic = ['italic', 'oblique'].includes(element.style.fontStyle.toLowerCase())
    const decoration = `${element.style.textDecorationLine} ${element.style.textDecoration}`.toLowerCase()
    const verticalAlign = element.style.verticalAlign.toLowerCase()
    const ancestor = element.parentElement
    let wrapped = false

    if (weight === 'bold' && !ancestor?.closest('strong,b,h1,h2,h3,h4,h5,h6,th')) {
      const strong = doc.createElement('strong')
      while (element.firstChild) strong.appendChild(element.firstChild)
      element.appendChild(strong)
      wrapped = true
    }
    if (italic && !ancestor?.closest('em,i')) {
      const em = doc.createElement('em')
      while (element.firstChild) em.appendChild(element.firstChild)
      element.appendChild(em)
      wrapped = true
    }
    if (decoration.includes('line-through') && !ancestor?.closest('s,del,strike')) {
      const strike = doc.createElement('s')
      while (element.firstChild) strike.appendChild(element.firstChild)
      element.appendChild(strike)
      wrapped = true
    }
    if (decoration.includes('underline') && !ancestor?.closest('u')) {
      const underline = doc.createElement('u')
      while (element.firstChild) underline.appendChild(element.firstChild)
      element.appendChild(underline)
      wrapped = true
    }
    if ((verticalAlign === 'super' || verticalAlign === 'sub') && !ancestor?.closest('sup,sub')) {
      const script = doc.createElement(verticalAlign === 'super' ? 'sup' : 'sub')
      while (element.firstChild) script.appendChild(element.firstChild)
      element.appendChild(script)
      wrapped = true
    }

    if (wrapped) element.removeAttribute('style')
  }
}

/**
 * Word represents each bullet with an mso-list paragraph and a marker span.
 * Turn those paragraphs into ordinary Markdown list items, retaining the
 * outline level for nested bullets.
 */
const normalizeWordLists = (doc: Document) => {
  const candidates = Array.from(doc.body.querySelectorAll<HTMLElement>('p, div'))
  candidates.forEach((element) => {
    const style = element.getAttribute('style') || ''
    if (!/mso-list\s*:/i.test(style) || /mso-list\s*:\s*ignore/i.test(style)) return
    const levelMatch = style.match(/level(\d+)/i)
    const level = Math.max(1, Number(levelMatch?.[1] || 1))
    const markerNodes = Array.from(element.querySelectorAll<HTMLElement>('*')).filter((node) =>
      /mso-list\s*:\s*ignore/i.test(node.getAttribute('style') || '')
    )
    const marker = markerNodes.map((node) => node.textContent || '').join('').trim()
    markerNodes.forEach((node) => node.remove())
    element.setAttribute('data-mdp-word-list-level', String(level))
    element.setAttribute('data-mdp-word-list-ordered', /^\d+[.)]/.test(marker) ? '1' : '0')
  })
}

/**
 * Turndown's GFM table rule only accepts a table whose first row consists of
 * <th> cells. Spreadsheet HTML and Google Docs often use <td> in the first row,
 * so promote that row instead of leaving an ugly raw HTML table.
 */
const normalizeTables = (doc: Document) => {
  doc.querySelectorAll('table').forEach((table) => {
    const rows = Array.from(table.rows)
    if (rows.length === 0) return
    for (const row of rows) {
      for (const child of Array.from(row.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE && !(child.textContent || '').trim()) child.remove()
      }
    }
    const firstRow = rows[0]
    for (const cell of Array.from(firstRow.cells)) {
      if (cell.tagName === 'TH') continue
      const th = doc.createElement('th')
      for (const attribute of Array.from(cell.attributes)) th.setAttribute(attribute.name, attribute.value)
      while (cell.firstChild) th.appendChild(cell.firstChild)
      cell.replaceWith(th)
    }
  })
}

const service = new TurndownService({
  headingStyle: 'atx',
  hr: '---',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  fence: '```',
  emDelimiter: '*',
  strongDelimiter: '**',
  linkStyle: 'inlined',
  br: '<br>',
})
service.use(gfm)

service.addRule('underlined', {
  filter: ['u'],
  replacement: (content) => `<u>${content}</u>`,
})

service.addRule('wordListItem', {
  filter: (node) =>
    node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).hasAttribute('data-mdp-word-list-level'),
  replacement: (content, node) => {
    const element = node as HTMLElement
    const level = Math.max(1, Number(element.getAttribute('data-mdp-word-list-level') || 1))
    const ordered = element.getAttribute('data-mdp-word-list-ordered') === '1'
    const indent = '  '.repeat(level - 1)
    const item = content
      .trim()
      .replace(/^\s*(?:[-*+·•▪◦‣]|\d+[.)])\s+/, '')
      .replace(/\n+/g, `\n${indent}  `)
    if (!item) return ''
    return `\n${indent}${ordered ? '1.' : '-'} ${item}\n`
  },
})

export const convertClipboardHtmlToMarkdown = (html: string): string => {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  cleanDocument(doc)
  normalizeWordLists(doc)
  normalizeInlineStyles(doc)
  normalizeTables(doc)

  const markdown = service.turndown(doc.body)
  return markdown.replace(/\n{3,}/g, '\n\n').trim()
}
