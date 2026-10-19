import type { WatermarkSettings } from '../stores/watermarkStore'
import { computeTiledAnchors, shouldDrawWatermark } from './watermarkLayout'

/**
 * Draw tiled text watermark onto an existing canvas context (composited into
 * the page bitmap so PDF stays a single JPEG per page — much smaller than PNG).
 */
export function drawTiledTextWatermarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  settings: WatermarkSettings,
  /** CSS-px → canvas-px scale (e.g. html2canvas scale). */
  cssToCanvasScale: number
): void {
  if (!shouldDrawWatermark(settings.enabled, settings.text)) {
    return
  }

  const cssWidth = width / cssToCanvasScale
  const cssHeight = height / cssToCanvasScale

  ctx.save()
  ctx.globalAlpha = settings.opacity
  ctx.fillStyle = settings.color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const fontPx = Math.max(8, settings.fontSize) * cssToCanvasScale
  ctx.font = `${settings.bold ? 'bold ' : ''}${fontPx}px "PingFang SC", "Microsoft YaHei", Arial, sans-serif`

  const anchors = computeTiledAnchors(
    cssWidth,
    cssHeight,
    settings.gapX,
    settings.gapY
  )
  const rad = (settings.rotate * Math.PI) / 180
  const label = settings.text.trim()

  for (const { x, y } of anchors) {
    ctx.save()
    ctx.translate(x * cssToCanvasScale, y * cssToCanvasScale)
    ctx.rotate(rad)
    ctx.fillText(label, 0, 0)
    ctx.restore()
  }

  ctx.restore()
}
