import { createRoot, type Root } from 'react-dom/client'
import type { ExportOptions, FontConfig } from 'dompdf.js'
import MarkdownDocument from '../components/MarkdownDocument'
import { useWatermarkStore } from '../stores/watermarkStore'
import { waitForExportContent, waitForNextPaint } from './pdfReadiness'
import { groupMermaidDiagrams, isolateCodeLines } from './pdfDomFixes'
import {
  addPdfOutline,
  collectPdfInternalLinks,
  collectPdfOutlineEntries,
} from './pdfOutline'
import {
  buildTextPdfWatermark,
  KATEX_FONT_FILES,
  parseKatexFontFile,
  TEXT_PDF_CJK_FONT_FAMILY,
  TEXT_PDF_MONO_FONT_FAMILY,
  needsFullFontCoverage,
} from './textPdfOptions'

/**
 * A4 is 595.28pt wide. With a 12mm margin on both sides the content box is
 * 527.24pt ≈ 703 CSS px, which is the width the off-screen document must use
 * so browser line breaks agree with the paginated PDF.
 */
const A4_WIDTH_PT = 595.28
const PAGE_MARGIN_PT = 34
const PAGE_CONTENT_WIDTH_PX = Math.round((A4_WIDTH_PT - PAGE_MARGIN_PT * 2) * (96 / 72))
// Bump this when the Common glyph set changes so an old installed service
// worker cannot keep serving the previous subset. Keep in sync with
// generate-offline.mjs.
const COMMON_FONT_QUERY = '?v=2'

const fontBytesPromises = new Map<string, Promise<Uint8Array>>()

const fetchFontBytes = (path: string): Promise<Uint8Array> => {
  const existing = fontBytesPromises.get(path)
  if (existing) return existing
  const promise = (async () => {
    const response = await fetch(path)
    if (!response.ok) {
      throw new Error(`Could not load PDF font ${path} (${response.status})`)
    }
    return new Uint8Array(await response.arrayBuffer())
  })().catch((error) => {
    fontBytesPromises.delete(path)
    throw error
  })
  fontBytesPromises.set(path, promise)
  return promise
}

/**
 * Load the local CJK + KaTeX fonts once and reuse them for later exports.
 * The Common subset covers the 3,500 most frequent Chinese characters and is
 * much quicker to fetch; the full fonts are only used for documents that
 * contain characters outside the subset.
 */
type TextPdfFontOptions = {
  useFull: boolean
  useMono: boolean
  katexFiles: readonly string[]
}

const loadTextPdfFontConfig = async ({
  useFull,
  useMono,
  katexFiles,
}: TextPdfFontOptions): Promise<FontConfig[]> => {
  const sources: Array<{ path: string; config: Omit<FontConfig, 'fontBytes'> }> = [
    {
      path: useFull
        ? '/fonts/SourceHanSansSC-Regular.ttf'
        : `/fonts/SourceHanSansSC-Regular-Common.ttf${COMMON_FONT_QUERY}`,
      config: {
        fontFamily: TEXT_PDF_CJK_FONT_FAMILY,
        fontWeight: 400,
        fontStyle: 'normal',
      },
    },
    {
      path: useFull
        ? '/fonts/NotoSansSC-Bold.ttf'
        : `/fonts/NotoSansSC-Bold-Common.ttf${COMMON_FONT_QUERY}`,
      config: {
        fontFamily: TEXT_PDF_CJK_FONT_FAMILY,
        fontWeight: 700,
        fontStyle: 'normal',
      },
    },
  ]

  if (useMono) {
    sources.push(
      {
        path: '/fonts/JetBrainsMono-Regular.ttf',
        config: {
          fontFamily: TEXT_PDF_MONO_FONT_FAMILY,
          fontWeight: 400,
          fontStyle: 'normal',
        },
      },
      {
        path: '/fonts/JetBrainsMono-Bold.ttf',
        config: {
          fontFamily: TEXT_PDF_MONO_FONT_FAMILY,
          fontWeight: 700,
          fontStyle: 'normal',
        },
      }
    )
  }

  for (const file of katexFiles) {
    const face = parseKatexFontFile(file)
    if (!face) continue
    sources.push({
      path: `/fonts/katex/${file}`,
      config: face,
    })
  }

  const bytes = await Promise.all(sources.map((source) => fetchFontBytes(source.path)))
  return sources.map((source, index) => ({
    ...source.config,
    fontBytes: bytes[index],
  }))
}

const katexFontFileByFace = new Map<string, string>()
for (const file of KATEX_FONT_FILES) {
  const face = parseKatexFontFile(file)
  if (face) {
    katexFontFileByFace.set(
      `${face.fontFamily}|${face.fontWeight}|${face.fontStyle}`,
      file
    )
  }
}

/**
 * KaTeX only uses a handful of its twenty font faces for a typical document.
 * Loading just the computed faces avoids hundreds of KB of needless font
 * downloads (and unused font objects in the generated PDF).
 */
const collectUsedKatexFontFiles = (container: HTMLElement): string[] => {
  if (!container.querySelector('.katex')) return []
  const used = new Set<string>()
  const nodes = container.querySelectorAll('.katex-html, .katex-html *')
  for (const node of Array.from(nodes)) {
    const style = getComputedStyle(node)
    const weight = Number.parseInt(style.fontWeight, 10) >= 600 ? 700 : 400
    const fontStyle = style.fontStyle === 'italic' || style.fontStyle === 'oblique' ? 'italic' : 'normal'
    for (const part of style.fontFamily.split(',')) {
      const family = part.trim().replace(/^['"]+|['"]+$/g, '')
      if (!family.startsWith('KaTeX_')) continue
      const file = katexFontFileByFace.get(`${family}|${weight}|${fontStyle}`)
      if (file) used.add(file)
    }
  }
  return KATEX_FONT_FILES.filter((file) => used.has(file))
}

let dompdfPromise: Promise<typeof import('dompdf.js')> | null = null

const loadDompdf = () => {
  if (!dompdfPromise) {
    dompdfPromise = import('dompdf.js').catch((error) => {
      dompdfPromise = null
      throw error
    })
  }
  return dompdfPromise
}

/**
 * Text actually rendered with the CJK text fonts. KaTeX's hidden MathML
 * annotations contain source operators (^, ∫, ∞ …) rendered with KaTeX fonts,
 * and must not push the whole document to the big fallback fonts.
 */
const collectCoverageText = (container: HTMLElement): string => {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  let text = ''
  let node = walker.nextNode()
  while (node) {
    const parent = node.parentElement
    if (!parent?.closest('.katex')) {
      text += node.textContent ?? ''
    }
    node = walker.nextNode()
  }
  return text
}

const sanitizeFilename = (filename: string) => {
  const cleaned = filename.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'document'
  return cleaned.replace(/\.pdf$/i, '')
}

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * Export a text-based, selectable PDF entirely in the browser. The rendered
 * DOM is measured by dompdf.js (Web Worker + WASM) and becomes vector text,
 * with embedded Chinese/math fonts, page numbers, Tagged PDF structure and
 * CSS break rules.
 */
export const generateTextPDF = async (
  markdownContent: string,
  filename: string
): Promise<void> => {
  if (!markdownContent.trim()) {
    throw new Error('文档内容为空，无法导出 PDF')
  }

  const host = document.createElement('div')
  host.setAttribute('data-pdf-text-export-root', 'true')
  // `position: fixed` makes dompdf.js paginate only the first page correctly
  // (the rest of the content is lost), so keep the host in the normal flow.
  host.style.position = 'absolute'
  host.style.left = '-10000px'
  host.style.top = '0'
  host.style.width = `${PAGE_CONTENT_WIDTH_PX}px`
  host.style.backgroundColor = '#ffffff'
  host.style.color = '#111827'
  host.style.pointerEvents = 'none'
  host.style.zIndex = '-1'
  document.body.appendChild(host)

  const root: Root = createRoot(host)
  root.render(<MarkdownDocument content={markdownContent} mode="pdf" />)

  try {
    const dompdfPromise = loadDompdf()
    const watermark = buildTextPdfWatermark(useWatermarkStore.getState().getSnapshot())
    const pickFontOptions = (): TextPdfFontOptions => ({
      useFull:
        needsFullFontCoverage(collectCoverageText(host)) ||
        (watermark ? needsFullFontCoverage(watermark.text) : false),
      useMono: Boolean(host.querySelector('pre, code, kbd')),
      katexFiles: collectUsedKatexFontFiles(host),
    })
    const fontOptionsKey = (options: TextPdfFontOptions) =>
      `${options.useFull}|${options.useMono}|${options.katexFiles.join(',')}`

    // Start the font download as soon as the first paint has committed instead
    // of afterwards: waiting for Mermaid/images/document.fonts can take several
    // seconds on a cold load, and font downloads are independent.
    await waitForNextPaint()
    const earlyFontOptions = pickFontOptions()
    const earlyFontsPromise = loadTextPdfFontConfig(earlyFontOptions)
    void earlyFontsPromise.catch(() => {})
    await waitForExportContent(host)
    isolateCodeLines(host)
    groupMermaidDiagrams(host)
    // Mermaid can add text after its module has loaded, so re-check once the
    // content is fully settled. If the requirement changed, use a new config;
    // the per-file fetch cache shares anything that was already started.
    const fontOptions = pickFontOptions()
    const [dompdfModule, fonts] = await Promise.all([
      dompdfPromise,
      fontOptionsKey(fontOptions) === fontOptionsKey(earlyFontOptions)
        ? earlyFontsPromise
        : loadTextPdfFontConfig(fontOptions),
    ])
    const dompdf = dompdfModule.default

    const options: ExportOptions = {
      format: 'a4',
      pagination: true,
      marginPt: PAGE_MARGIN_PT,
      backgroundColor: '#ffffff',
      useCORS: true,
      compress: true,
      objectStreams: true,
      fontConfig: fonts,
      metadata: {
        title: filename.trim() || 'document',
        creator: 'markdowntopdf.cn',
      },
      pageConfig: {
        footer: {
          content: '${currentPage} / ${totalPages}',
          height: 30,
          contentColor: '#9ca3af',
          contentFontSize: 9,
          contentPosition: 'center',
        },
      },
      paginationRules: {
        orphans: 2,
        widows: 2,
        keepHeadingsWithNext: true,
      },
      repeatTableHeaders: true,
      tagged: true,
      lang: document.documentElement.lang || 'en',
      ...(watermark ? { watermark } : {}),
    }

    let pageBreaks: number[] = []
    try {
      pageBreaks = dompdfModule.computePageBreaks(host, options)
    } catch (error) {
      console.warn('PDF outline: page-break calculation failed', error)
    }

    const blob = await dompdf(host, options)
    let result = blob
    try {
      const entries = collectPdfOutlineEntries(host, pageBreaks)
      const internalLinks = collectPdfInternalLinks(host, pageBreaks)
      result = await addPdfOutline(blob, entries, internalLinks)
    } catch (error) {
      console.warn('PDF outline: could not add bookmarks', error)
    }
    downloadBlob(result, `${sanitizeFilename(filename)}.pdf`)
  } finally {
    root.unmount()
    host.remove()
  }
}
