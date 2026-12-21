import { createRoot, Root } from 'react-dom/client'
import jsPDF from 'jspdf'
import html2canvas from 'html2canvas'
import MarkdownDocument from '../components/MarkdownDocument'
import { useWatermarkStore } from '../stores/watermarkStore'
import { computeCanvasSliceStarts } from './pdfPagination'
import { drawTiledTextWatermarkOnCanvas } from './watermarkDraw'

const A4_WIDTH_PX = 794 // ~210mm at 96dpi
const PDF_MARGIN_MM = 12
/** 1.5 keeps text sharp while cutting bitmap size vs scale 2. */
const CANVAS_SCALE = 1.5
const JPEG_QUALITY = 0.82
/** Search upward for a safe break (~150 CSS px at scale 1.5 → 225 canvas px). */
const BREAK_SEARCH_RANGE_PX = 225

const waitForNextPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve())
    })
  })

const waitForImages = async (container: HTMLElement) => {
  const images = Array.from(container.querySelectorAll('img'))
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve()
            return
          }
          img.onload = () => resolve()
          img.onerror = () => resolve()
        })
    )
  )
}

/**
 * Mermaid renders asynchronously (its module is loaded on demand). Wait for
 * every diagram in the export container to settle before taking the canvas
 * snapshot, otherwise diagrams would be blank when exporting from edit mode.
 */
const waitForMermaid = async (container: HTMLElement, timeoutMs = 15000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!container.querySelector('[data-mermaid-state="loading"]')) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

const waitForFonts = async () => {
  if (typeof document !== 'undefined' && document.fonts) {
    await document.fonts.ready
  }
}

const sanitizeFilename = (filename: string) => {
  const cleaned = filename.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'document'
  return cleaned.replace(/\.pdf$/i, '')
}

/** Sample a canvas row: treat as white if most pixels are near-white. */
const createWhiteRowDetector = (canvas: HTMLCanvasElement) => {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    return () => false
  }

  const { width } = canvas
  const sampleStep = Math.max(1, Math.floor(width / 80))

  return (y: number) => {
    if (y < 0 || y >= canvas.height) return false
    const row = ctx.getImageData(0, y, width, 1).data
    let whiteCount = 0
    let samples = 0
    for (let x = 0; x < width; x += sampleStep) {
      const i = x * 4
      const r = row[i]
      const g = row[i + 1]
      const b = row[i + 2]
      const a = row[i + 3]
      samples += 1
      if (a < 10 || (r > 248 && g > 248 && b > 248)) {
        whiteCount += 1
      }
    }
    return samples > 0 && whiteCount / samples >= 0.92
  }
}

const isKeepWithNextBlock = (
  el: HTMLElement,
  next: HTMLElement | undefined
): boolean => {
  if (/^H[1-6]$/.test(el.tagName)) return true
  // Avoid orphaning a label paragraph above a list (e.g. 「贡献与代表项目：」)
  if (
    el.tagName === 'P' &&
    next &&
    (next.tagName === 'UL' || next.tagName === 'OL')
  ) {
    return true
  }
  return false
}

/**
 * Collect Y offsets (canvas pixels) at the top of each top-level markdown block.
 * Page breaks prefer these boundaries so headings are never bisected.
 * Breaks immediately after keep-with-next blocks are skipped to avoid orphans.
 */
const collectBlockBreakOffsets = (
  host: HTMLElement,
  scale: number
): number[] => {
  const docRoot =
    (host.querySelector('.markdown-document') as HTMLElement | null) ?? host
  const hostTop = host.getBoundingClientRect().top
  const children = Array.from(docRoot.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement
  )
  const breaks: number[] = []

  children.forEach((child, index) => {
    if (index === 0) return
    const prev = children[index - 1]
    if (isKeepWithNextBlock(prev, child)) {
      // Prefer breaking before the keep-with-next block instead
      return
    }
    const top = child.getBoundingClientRect().top - hostTop
    const y = Math.round(top * scale)
    if (y > 0) {
      breaks.push(y)
    }
  })

  // Also allow breaking before keep-with-next blocks themselves
  children.forEach((child, index) => {
    const next = children[index + 1]
    if (!isKeepWithNextBlock(child, next)) return
    const top = child.getBoundingClientRect().top - hostTop
    const y = Math.round(top * scale)
    if (y > 0) {
      breaks.push(y)
    }
  })

  return Array.from(new Set(breaks)).sort((a, b) => a - b)
}

export const generatePDF = async (
  markdownContent: string,
  filename: string
): Promise<void> => {
  if (!markdownContent.trim()) {
    throw new Error('文档内容为空，无法导出 PDF')
  }

  const host = document.createElement('div')
  host.setAttribute('data-pdf-export-root', 'true')
  host.style.position = 'fixed'
  host.style.left = '-10000px'
  host.style.top = '0'
  host.style.width = `${A4_WIDTH_PX}px`
  host.style.padding = '40px'
  host.style.backgroundColor = '#ffffff'
  host.style.color = '#111827'
  host.style.boxSizing = 'border-box'
  host.style.zIndex = '-1'
  host.style.pointerEvents = 'none'

  document.body.appendChild(host)

  let root: Root | null = createRoot(host)
  root.render(<MarkdownDocument content={markdownContent} mode="pdf" />)

  try {
    await waitForNextPaint()
    await waitForMermaid(host)
    await waitForImages(host)
    await waitForFonts()
    await new Promise((resolve) => setTimeout(resolve, 50))

    const preferredBreaks = collectBlockBreakOffsets(host, CANVAS_SCALE)

    const canvas = await html2canvas(host, {
      scale: CANVAS_SCALE,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: A4_WIDTH_PX,
    })

    const pdf = new jsPDF('p', 'mm', 'a4')
    const pageWidth = pdf.internal.pageSize.getWidth()
    const pageHeight = pdf.internal.pageSize.getHeight()
    const contentWidth = pageWidth - PDF_MARGIN_MM * 2
    const contentHeight = pageHeight - PDF_MARGIN_MM * 2

    const imgWidth = contentWidth
    const pageCanvasHeight = (contentHeight * canvas.width) / imgWidth
    const isWhiteRow = createWhiteRowDetector(canvas)
    const sliceStarts = computeCanvasSliceStarts(
      canvas.height,
      pageCanvasHeight,
      isWhiteRow,
      BREAK_SEARCH_RANGE_PX,
      preferredBreaks
    )

    const watermark = useWatermarkStore.getState().getSnapshot()

    // Always paint a full content-box tall page so short last pages still get
    // full-area watermark coverage (white padding compresses well in JPEG).
    const fullPageCanvasHeight = Math.max(1, Math.ceil(pageCanvasHeight))

    for (let pageIndex = 0; pageIndex < sliceStarts.length; pageIndex += 1) {
      const startY = sliceStarts[pageIndex]
      const endY =
        pageIndex + 1 < sliceStarts.length
          ? sliceStarts[pageIndex + 1]
          : canvas.height
      const sliceHeight = Math.max(1, endY - startY)

      const pageCanvas = document.createElement('canvas')
      pageCanvas.width = canvas.width
      pageCanvas.height = fullPageCanvasHeight

      const ctx = pageCanvas.getContext('2d')
      if (!ctx) {
        throw new Error('无法创建 PDF 画布')
      }

      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height)
      ctx.drawImage(
        canvas,
        0,
        startY,
        canvas.width,
        sliceHeight,
        0,
        0,
        canvas.width,
        sliceHeight
      )

      // Composite watermark into the page JPEG (avoids multi-MB PNG layers).
      try {
        drawTiledTextWatermarkOnCanvas(
          ctx,
          pageCanvas.width,
          pageCanvas.height,
          watermark,
          CANVAS_SCALE
        )
      } catch (err) {
        console.warn('watermark: draw failed', err)
      }

      const pageData = pageCanvas.toDataURL('image/jpeg', JPEG_QUALITY)

      if (pageIndex > 0) {
        pdf.addPage()
      }

      pdf.addImage(
        pageData,
        'JPEG',
        PDF_MARGIN_MM,
        PDF_MARGIN_MM,
        imgWidth,
        contentHeight
      )
    }

    pdf.save(`${sanitizeFilename(filename)}.pdf`)
  } finally {
    root?.unmount()
    root = null
    if (host.parentNode) {
      host.parentNode.removeChild(host)
    }
  }
}
