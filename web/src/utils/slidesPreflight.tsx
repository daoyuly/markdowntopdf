import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import SlideCanvas from '../components/SlideCanvas'
import { waitForExportContent, waitForNextPaint } from './pdfReadiness'
import type { SlideDeck } from './slidesExtraction'
import type { SlideThemeId } from './slideThemes'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from './slideCanvas'

export interface SlideOverflowIssue {
  /** Zero-based slide index. */
  slideIndex: number
  title: string
  vertical: number
  horizontal: number
}

const createProbeHost = () => {
  const host = document.createElement('div')
  host.setAttribute('data-slides-overflow-probe', 'true')
  host.setAttribute('aria-hidden', 'true')
  host.style.position = 'fixed'
  host.style.left = '-20000px'
  host.style.top = '0'
  host.style.width = `${SLIDE_WIDTH}px`
  host.style.height = `${SLIDE_HEIGHT}px`
  host.style.pointerEvents = 'none'
  host.style.opacity = '0'
  host.style.zIndex = '-1'
  document.body.appendChild(host)
  return host
}

/**
 * Measure the whole slide, including components that keep their own
 * horizontal scrollbar (pre, tables, Mermaid, sheet embeds). The outer scroll
 * container alone misses that content because the inner scroller absorbs the
 * width, and html2canvas would then export only its visible left edge.
 */
export const measureSlideOverflow = (
  documentRoot: HTMLElement
): { vertical: number; horizontal: number } => {
  let vertical = Math.max(
    0,
    documentRoot.scrollHeight - documentRoot.clientHeight
  )
  let horizontal = Math.max(
    0,
    documentRoot.scrollWidth - documentRoot.clientWidth
  )
  for (const element of Array.from(documentRoot.querySelectorAll<HTMLElement>('*'))) {
    const style = getComputedStyle(element)
    const scrollableX = style.overflowX === 'auto' || style.overflowX === 'scroll'
    const scrollableY = style.overflowY === 'auto' || style.overflowY === 'scroll'
    if (!scrollableX && !scrollableY) continue
    if (scrollableX) {
      horizontal = Math.max(horizontal, element.scrollWidth - element.clientWidth)
    }
    if (scrollableY) {
      vertical = Math.max(vertical, element.scrollHeight - element.clientHeight)
    }
  }
  return { vertical: Math.max(0, vertical), horizontal: Math.max(0, horizontal) }
}

/**
 * Render every slide with the exact same component and theme as the stage,
 * wait for async content, and measure the real DOM. A hard character budget
 * cannot know whether 40 lines of code, a table with wrapped headings or a
 * Mermaid graph fits, so this probe is the source of truth.
 */
export const findOverflowingSlides = async (
  deck: SlideDeck,
  theme: SlideThemeId
): Promise<SlideOverflowIssue[]> => {
  if (deck.slides.length === 0) return []
  const host = createProbeHost()
  const root = createRoot(host)
  const issues: SlideOverflowIssue[] = []

  try {
    for (let slideIndex = 0; slideIndex < deck.slides.length; slideIndex += 1) {
      const slide = deck.slides[slideIndex]
      flushSync(() => {
        root.render(
          <SlideCanvas
            key={slide.id}
            slide={slide}
            definitions={deck.definitions}
            theme={theme}
            flat
          />
        )
      })
      await waitForExportContent(host)
      await waitForNextPaint()
      if (host.querySelector('[data-mermaid-state="loading"]')) {
        throw new Error(`Mermaid did not finish on slide ${slideIndex + 1}`)
      }
      const documentRoot = host.querySelector<HTMLElement>('.slides-document')
      if (!documentRoot) continue
      const { vertical, horizontal } = measureSlideOverflow(documentRoot)
      if (vertical > 1 || horizontal > 1) {
        issues.push({ slideIndex, title: slide.title, vertical, horizontal })
      }
    }
    return issues
  } finally {
    root.unmount()
    host.remove()
  }
}
