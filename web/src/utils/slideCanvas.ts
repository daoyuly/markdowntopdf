/**
 * A slide has one fixed logical size. The presentation view and the PDF
 * exporter both render this same coordinate system; only the outer viewport
 * transform changes between screens. This is what makes a page's line breaks,
 * font rhythm and overflow independent of the speaker's display.
 */
export const SLIDE_WIDTH = 1440
export const SLIDE_HEIGHT = 810

export const computeSlideScale = (stageWidth: number, stageHeight: number): number => {
  if (!Number.isFinite(stageWidth) || !Number.isFinite(stageHeight)) return 0
  if (stageWidth <= 0 || stageHeight <= 0) return 0
  return Math.min(stageWidth / SLIDE_WIDTH, stageHeight / SLIDE_HEIGHT)
}
