import { createRoot, type Root } from 'react-dom/client'
import type { ExportOptions, FontConfig } from 'dompdf.js'
import MarkdownDocument from '../components/MarkdownDocument'
import { useWatermarkStore } from '../stores/watermarkStore'
import { waitForExportContent } from './pdfReadiness'
import { isolateCodeLines } from './pdfDomFixes'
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

const fontConfigPromises = new Map<boolean, Promise<FontConfig[]>>()

const fetchFontBytes = async (path: string): Promise<Uint8Array> => {
  const response = await fetch(path)
  if (!response.ok) {
    throw new Error(`Could not load PDF font ${path} (${response.status})`)
  }
  return new Uint8Array(await response.arrayBuffer())
}

/**
 * Load the local CJK + KaTeX fonts once and reuse them for later exports.
 * The Common subset covers the 3,500 most frequent Chinese characters and is
 * much quicker to fetch; the full fonts are only used for documents that
 * contain characters outside the subset.
 */
const loadTextPdfFontConfig = (useFull: boolean): Promise<FontConfig[]> => {
  const existing = fontConfigPromises.get(useFull)
  if (existing) return existing

  const promise = (async () => {
      const [cjkBytes, cjkBoldBytes, monoBytes, monoBoldBytes, ...katexBytes] =
        await Promise.all([
          fetchFontBytes(
            useFull
              ? '/fonts/SourceHanSansSC-Regular.ttf'
              : '/fonts/SourceHanSansSC-Regular-Common.ttf'
          ),
          fetchFontBytes(
            useFull ? '/fonts/NotoSansSC-Bold.ttf' : '/fonts/NotoSansSC-Bold-Common.ttf'
          ),
          fetchFontBytes('/fonts/JetBrainsMono-Regular.ttf'),
          fetchFontBytes('/fonts/JetBrainsMono-Bold.ttf'),
          ...KATEX_FONT_FILES.map((file) => fetchFontBytes(`/fonts/katex/${file}`)),
        ])

      const config: FontConfig[] = [
        {
          fontFamily: TEXT_PDF_CJK_FONT_FAMILY,
          fontBytes: cjkBytes,
          fontWeight: 400,
          fontStyle: 'normal',
        },
        {
          fontFamily: TEXT_PDF_CJK_FONT_FAMILY,
          fontBytes: cjkBoldBytes,
          fontWeight: 700,
          fontStyle: 'normal',
        },
        {
          fontFamily: TEXT_PDF_MONO_FONT_FAMILY,
          fontBytes: monoBytes,
          fontWeight: 400,
          fontStyle: 'normal',
        },
        {
          fontFamily: TEXT_PDF_MONO_FONT_FAMILY,
          fontBytes: monoBoldBytes,
          fontWeight: 700,
          fontStyle: 'normal',
        },
      ]

      KATEX_FONT_FILES.forEach((file, index) => {
        const face = parseKatexFontFile(file)
        if (!face) return
        config.push({
          ...face,
          fontBytes: katexBytes[index],
        })
      })
      return config
    })().catch((error) => {
      fontConfigPromises.delete(useFull)
      throw error
    })
  fontConfigPromises.set(useFull, promise)
  return promise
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
    await waitForExportContent(host)
    isolateCodeLines(host)
    const dompdfModule = await loadDompdf()
    const dompdf = dompdfModule.default
    const watermark = buildTextPdfWatermark(useWatermarkStore.getState().getSnapshot())
    const useFullFonts =
      needsFullFontCoverage(collectCoverageText(host)) ||
      (watermark ? needsFullFontCoverage(watermark.text) : false)
    const fonts = await loadTextPdfFontConfig(useFullFonts)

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
