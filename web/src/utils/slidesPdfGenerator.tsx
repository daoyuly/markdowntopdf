import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import jsPDF from 'jspdf'
import html2canvas from 'html2canvas'
import SlideCanvas from '../components/SlideCanvas'
import { waitForExportContent, waitForNextPaint } from './pdfReadiness'
import type { SlideDeck } from './slidesExtraction'
import type { SlideThemeId } from './slideThemes'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from './slideCanvas'

/** 13.333 × 7.5 in at 72 dpi: the standard 16:9 slide size. */
const PAGE_WIDTH_PT = 960
const PAGE_HEIGHT_PT = 540
const CAPTURE_SCALE = 2

const sanitizeFilename = (filename: string) => {
  const cleaned = filename.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'slides'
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

const createExportHost = () => {
  const host = document.createElement('div')
  host.setAttribute('data-slides-pdf-export-root', 'true')
  host.setAttribute('aria-hidden', 'true')
  host.style.position = 'fixed'
  host.style.left = '-20000px'
  host.style.top = '0'
  host.style.width = `${SLIDE_WIDTH}px`
  host.style.height = `${SLIDE_HEIGHT}px`
  host.style.pointerEvents = 'none'
  host.style.zIndex = '-1'
  document.body.appendChild(host)
  return host
}

/**
 * Export one rendered slide per 16:9 PDF page with the currently selected
 * theme. The caller must run findOverflowingSlides first: an overfull page is
 * intentionally not silently clipped. We keep the exporter image-based so
 * gradients, Mermaid and KaTeX match the stage pixel-for-pixel.
 */
export const generateSlidesPDF = async (
  deck: SlideDeck,
  filename: string,
  theme: SlideThemeId
): Promise<void> => {
  if (deck.slides.length === 0) {
    throw new Error('No slides to export')
  }

  const host = createExportHost()
  const root = createRoot(host)
  try {
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'pt',
      format: [PAGE_WIDTH_PT, PAGE_HEIGHT_PT],
      compress: true,
      putOnlyUsedFonts: true,
    })
    pdf.setProperties({
      title: filename.trim() || 'slides',
      creator: 'markdowntopdf.cn',
      subject: 'Slides exported from Markdown',
    })

    for (let index = 0; index < deck.slides.length; index += 1) {
      flushSync(() => {
        root.render(
          <SlideCanvas
            key={deck.slides[index].id}
            slide={deck.slides[index]}
            definitions={deck.definitions}
            theme={theme}
            flat
            scrollable={false}
          />
        )
      })
      await waitForExportContent(host)
      await waitForNextPaint()
      if (host.querySelector('[data-mermaid-state="loading"]')) {
        throw new Error(`Mermaid did not finish on slide ${index + 1}`)
      }
      const canvas = host.querySelector<HTMLElement>('.slides-canvas')
      if (!canvas) throw new Error('Slide export canvas is missing')
      const snapshot = await html2canvas(canvas, {
        scale: CAPTURE_SCALE,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#fff',
        logging: false,
        windowWidth: SLIDE_WIDTH,
        windowHeight: SLIDE_HEIGHT,
      })
      if (index > 0) pdf.addPage([PAGE_WIDTH_PT, PAGE_HEIGHT_PT], 'landscape')
      pdf.addImage(
        snapshot.toDataURL('image/png'),
        'PNG',
        0,
        0,
        PAGE_WIDTH_PT,
        PAGE_HEIGHT_PT,
        undefined,
        'FAST'
      )
    }

    const baseName = sanitizeFilename(filename)
    const safeName = baseName.toLowerCase().endsWith('-slides') ? baseName : `${baseName}-slides`
    downloadBlob(pdf.output('blob'), `${safeName}.pdf`)
  } finally {
    root.unmount()
    host.remove()
  }
}
