import './ShanyeSlides.css'
import type { CSSProperties, Ref } from 'react'
import MarkdownDocument from './MarkdownDocument'
import {
  withSlideDefinitions,
  type Slide,
  type SlideDeck,
} from '../utils/slidesExtraction'
import type { SlideThemeId } from '../utils/slideThemes'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../utils/slideCanvas'

interface SlideCanvasProps {
  slide: Slide
  definitions: SlideDeck['definitions']
  theme: SlideThemeId
  /** Fixed logical canvas; the presenter/measure/export contexts decide how to scale it. */
  style?: CSSProperties
  className?: string
  ariaLabel?: string
  documentRef?: Ref<HTMLDivElement>
  /**
   * Preview and the overflow probe need a scrollable document. Export must
   * not include a scrollbar, and a passing export has no overflow anyway.
   */
  scrollable?: boolean
  flat?: boolean
}

/**
 * The single slide renderer used by the viewport, the hidden overflow probe,
 * and the slide PDF exporter. Keeping one component here means all three
 * contexts make exactly the same line breaks and use the same theme CSS.
 */
const SlideCanvas = ({
  slide,
  definitions,
  theme,
  style,
  className,
  ariaLabel,
  documentRef,
  scrollable = true,
  flat = false,
}: SlideCanvasProps) => {
  const content = withSlideDefinitions(slide, definitions)
  return (
    <section
      className={`slides-canvas slides-theme-${theme} shrink-0 overflow-hidden ${
        flat ? 'rounded-none shadow-none' : 'rounded-lg shadow-2xl'
      } ${className ?? ''}`}
      data-slide-theme={theme}
      data-slide-layout={slide.layout}
      data-slide-continued={slide.continued ? 'true' : undefined}
      aria-label={ariaLabel}
      style={{ width: SLIDE_WIDTH, height: SLIDE_HEIGHT, ...style }}
    >
      <div className="slides-canvas-inner h-full w-full overflow-hidden px-[5%] py-[4.5%]">
        <div
          ref={documentRef}
          className={`slides-document h-full pr-1 ${
            scrollable ? 'overflow-y-auto' : 'overflow-hidden'
          }`}
        >
          <MarkdownDocument content={content} eagerImages />
        </div>
      </div>
    </section>
  )
}

export default SlideCanvas
