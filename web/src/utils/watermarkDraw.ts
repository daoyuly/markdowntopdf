import type jsPDF from 'jspdf'
import type { WatermarkSettings } from '../stores/watermarkStore'
import { computeTiledAnchors, shouldDrawWatermark } from './watermarkLayout'

const PX_PER_MM = 96 / 25.4
const RENDER_SCALE = 2

/**
 * Draw a tiled text watermark on the current jsPDF page via offscreen canvas
 * (browser fonts → Chinese supported). Failures are logged, never thrown to caller.
 */
export function drawTiledTextWatermark(
  pdf: jsPDF,
  settings: WatermarkSettings
): void {
  if (!shouldDrawWatermark(settings.enabled, settings.text)) {
    return
  }

  try {
    const pageWidthMm = pdf.internal.pageSize.getWidth()
    const pageHeightMm = pdf.internal.pageSize.getHeight()
    const cssWidth = pageWidthMm * PX_PER_MM
    const cssHeight = pageHeightMm * PX_PER_MM
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(cssWidth * RENDER_SCALE))
    canvas.height = Math.max(1, Math.round(cssHeight * RENDER_SCALE))

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      console.warn('watermark: failed to get canvas context')
      return
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.globalAlpha = settings.opacity
    ctx.fillStyle = settings.color
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const fontPx = Math.max(8, settings.fontSize) * RENDER_SCALE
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
      ctx.translate(x * RENDER_SCALE, y * RENDER_SCALE)
      ctx.rotate(rad)
      ctx.fillText(label, 0, 0)
      ctx.restore()
    }

    const dataUrl = canvas.toDataURL('image/png')
    pdf.addImage(dataUrl, 'PNG', 0, 0, pageWidthMm, pageHeightMm)
  } catch (err) {
    console.warn('watermark: draw failed', err)
  }
}
