import type { PDFRef } from 'pdf-lib'

export interface PdfOutlineEntry {
  title: string
  level: number
  /** 0-based index into the final PDF pages. */
  pageIndex: number
}

export interface PdfInternalLink {
  /** URL hash as it appears in the link, e.g. "#%E6%95%B0%E5%AD%A6%E5%85%AC%E5%BC%8F". */
  hash: string
  pageIndex: number
  /** Index into the document's heading list, when the target is a heading. */
  headingIndex?: number
}

interface OutlineNode extends PdfOutlineEntry {
  children: OutlineNode[]
}

const toTree = (entries: PdfOutlineEntry[]): OutlineNode[] => {
  const roots: OutlineNode[] = []
  const stack: OutlineNode[] = []

  for (const entry of entries) {
    const node: OutlineNode = { ...entry, children: [] }
    while (stack.length > 0 && stack[stack.length - 1].level >= entry.level) {
      stack.pop()
    }
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node)
    } else {
      roots.push(node)
    }
    stack.push(node)
  }
  return roots
}

const descendants = (node: OutlineNode): number =>
  node.children.reduce((total, child) => total + 1 + descendants(child), 0)

/**
 * Build bookmark entries from headings. `pageBreaks` are the page start
 * offsets returned by dompdf.js computePageBreaks (CSS px from the top of
 * the export root), so a heading's page is the number of breaks before it.
 */
export const collectPdfOutlineEntries = (
  container: HTMLElement,
  pageBreaks: number[]
): PdfOutlineEntry[] => {
  const rootTop = container.getBoundingClientRect().top
  const breaks = pageBreaks.filter((value) => Number.isFinite(value) && value > 0)
  const headings = Array.from(
    container.querySelectorAll('h1, h2, h3, h4, h5, h6')
  ) as HTMLElement[]

  const entries: PdfOutlineEntry[] = []
  for (const heading of headings) {
    const title = (heading.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!title) continue
    const top = heading.getBoundingClientRect().top - rootTop
    let pageIndex = 0
    for (const boundary of breaks) {
      if (boundary <= top + 0.5) pageIndex += 1
      else break
    }
    entries.push({
      title,
      level: Number(heading.tagName.slice(1)),
      pageIndex,
    })
  }
  return entries
}

const pageForTop = (top: number, breaks: number[]): number => {
  let pageIndex = 0
  for (const boundary of breaks) {
    if (boundary <= top + 0.5) pageIndex += 1
    else break
  }
  return pageIndex
}

/**
 * Anchor links (`[TOC](#heading)`) become ordinary web URLs in dompdf.js.
 * Collect their target page so they can be turned into real in-PDF links.
 */
export const collectPdfInternalLinks = (
  container: HTMLElement,
  pageBreaks: number[]
): PdfInternalLink[] => {
  const rootTop = container.getBoundingClientRect().top
  const breaks = pageBreaks.filter((value) => Number.isFinite(value) && value > 0)
  const headings = Array.from(
    container.querySelectorAll('h1, h2, h3, h4, h5, h6')
  ) as HTMLElement[]
  const links = new Map<string, PdfInternalLink>()

  for (const anchor of Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const rawHref = anchor.getAttribute('href')
    if (!rawHref || !rawHref.startsWith('#')) continue
    try {
      const hash = new URL(anchor.href).hash
      if (!hash) continue
      const id = decodeURIComponent(hash.slice(1))
      const target = document.getElementById(id)
      if (!target || !container.contains(target)) continue
      const top = target.getBoundingClientRect().top - rootTop
      const headingIndex = target instanceof HTMLElement ? headings.indexOf(target) : -1
      links.set(hash, {
        hash,
        pageIndex: pageForTop(top, breaks),
        ...(headingIndex >= 0 ? { headingIndex } : {}),
      })
    } catch {
      // Ignore malformed anchors; they stay as ordinary links.
    }
  }

  return Array.from(links.values())
}

/**
 * Add nested PDF outline entries (bookmarks) with pdf-lib. dompdf.js does
 * not emit an outline itself, and converts internal `#anchor` links into
 * links to the website. This post-process step adds bookmarks and turns
 * those anchors into in-document PDF destinations, leaving the rest of the
 * document (including its Tagged structure and external links) untouched.
 */
export const addPdfOutline = async (
  source: Blob,
  entries: PdfOutlineEntry[],
  internalLinks: PdfInternalLink[] = []
): Promise<Blob> => {
  if (entries.length === 0 && internalLinks.length === 0) return source

  const { PDFArray, PDFDocument, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef } =
    await import('pdf-lib')
  const pdf = await PDFDocument.load(await source.arrayBuffer(), {
    updateMetadata: false,
  })
  const pageCount = pdf.getPageCount()
  const pages = pdf.getPages()
  const context = pdf.context

  // dompdf.js's computePageBreaks only models implicit page breaks and
  // explicit [pageBreak] attributes; CSS break-avoid rules can move headings
  // to the next page. The Tagged PDF structure tree knows the real page of
  // every H1–H6 element, so use it whenever the heading sequence matches.
  const structureHeadings: { level: number; pageIndex: number }[] = []
  const structureRoot = pdf.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict)
  if (structureRoot) {
    const pageRefs = pages.map((page) => page.ref.toString())
    const seen = new Set<string>()
    const visit = (node: unknown) => {
      if (!node) return
      if (node instanceof PDFRef) {
        const key = node.toString()
        if (seen.has(key)) return
        seen.add(key)
        visit(context.lookup(node))
        return
      }
      if (node instanceof PDFArray) {
        for (let index = 0; index < node.size(); index += 1) visit(node.get(index))
        return
      }
      if (!(node instanceof PDFDict)) return
      const tag = node.get(PDFName.of('S'))?.toString() ?? ''
      const match = /^\/H([1-6])$/.exec(tag)
      if (match) {
        const pageRef = node.get(PDFName.of('Pg'))
        const pageIndex = pageRef ? pageRefs.indexOf(pageRef.toString()) : -1
        if (pageIndex >= 0) {
          structureHeadings.push({ level: Number(match[1]), pageIndex })
        }
      }
      const kids = node.get(PDFName.of('K'))
      if (kids) visit(kids)
    }
    visit(structureRoot.get(PDFName.of('K')))
  }

  const structureMatches =
    structureHeadings.length === entries.length &&
    structureHeadings.every((heading, index) => heading.level === entries[index].level)
  const mappedEntries = structureMatches
    ? entries.map((entry, index) => ({
        ...entry,
        pageIndex: structureHeadings[index].pageIndex,
      }))
    : entries
  const valid = mappedEntries.filter(
    (entry) => entry.pageIndex >= 0 && entry.pageIndex < pageCount
  )
  if (valid.length === 0 && internalLinks.length === 0) return source

  const pageForHeadingIndex = (index: number): number | undefined =>
    structureHeadings[index]?.pageIndex

  if (structureMatches && structureHeadings.length > 0) {
    internalLinks = internalLinks.map((link) => {
      const exact = link.headingIndex === undefined ? undefined : pageForHeadingIndex(link.headingIndex)
      return exact === undefined ? link : { ...link, pageIndex: exact }
    })
  }

  const createItems = (nodes: OutlineNode[], parentRef: PDFRef): PDFRef[] => {
    const refs = nodes.map(() => context.nextRef())
    nodes.forEach((node, index) => {
      const item = context.obj({})
      item.set(PDFName.of('Title'), PDFHexString.fromText(node.title))
      item.set(PDFName.of('Parent'), parentRef)
      if (index > 0) item.set(PDFName.of('Prev'), refs[index - 1])
      if (index < nodes.length - 1) item.set(PDFName.of('Next'), refs[index + 1])
      item.set(
        PDFName.of('Dest'),
        context.obj([pages[node.pageIndex].ref, PDFName.of('Fit')])
      )
      if (node.children.length > 0) {
        const children = createItems(node.children, refs[index])
        item.set(PDFName.of('First'), children[0])
        item.set(PDFName.of('Last'), children[children.length - 1])
        item.set(PDFName.of('Count'), PDFNumber.of(descendants(node)))
      }
      context.assign(refs[index], item)
    })
    return refs
  }

  const roots = toTree(valid)
  if (roots.length > 0) {
    const outlinesRef = context.nextRef()
    const rootRefs = createItems(roots, outlinesRef)
    const outlines = context.obj({})
    outlines.set(PDFName.of('Type'), PDFName.of('Outlines'))
    outlines.set(PDFName.of('First'), rootRefs[0])
    outlines.set(PDFName.of('Last'), rootRefs[rootRefs.length - 1])
    outlines.set(PDFName.of('Count'), PDFNumber.of(valid.length))
    context.assign(outlinesRef, outlines)

    pdf.catalog.set(PDFName.of('Outlines'), outlinesRef)
    pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
  }

  if (internalLinks.length > 0) {
    const linkPages = new Map(
      internalLinks
        .filter((link) => link.pageIndex >= 0 && link.pageIndex < pageCount)
        .map((link) => [link.hash, link.pageIndex] as const)
    )
    for (const page of pages) {
      const annots = page.node.Annots()
      if (!annots) continue
      for (let index = 0; index < annots.size(); index += 1) {
        const annot = context.lookup(annots.get(index), PDFDict)
        if (!annot) continue
        if (
          annot.get(PDFName.of('Subtype'))?.toString() !== '/Link' ||
          annot.has(PDFName.of('Dest'))
        ) {
          continue
        }
        const action = annot.lookup(PDFName.of('A'), PDFDict)
        if (!action) continue
        const uriObject = action.get(PDFName.of('URI'))
        if (!uriObject) continue
        const uri =
          'decodeText' in uriObject && typeof uriObject.decodeText === 'function'
            ? uriObject.decodeText()
            : uriObject.toString()
        let hash = ''
        try {
          hash = new URL(uri).hash
        } catch {
          continue
        }
        const targetPage = linkPages.get(hash)
        if (targetPage === undefined) continue

        annot.delete(PDFName.of('A'))
        annot.set(
          PDFName.of('Dest'),
          context.obj([pages[targetPage].ref, PDFName.of('Fit')])
        )
      }
    }
  }

  const bytes = await pdf.save({ useObjectStreams: true })
  return new Blob([bytes], { type: 'application/pdf' })
}
