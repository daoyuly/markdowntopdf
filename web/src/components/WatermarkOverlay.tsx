import { useMemo } from 'react'
import { useWatermarkStore } from '../stores/watermarkStore'
import { computeTiledAnchors, shouldDrawWatermark } from '../utils/watermarkLayout'

const OVERLAY_WIDTH = 900
const OVERLAY_HEIGHT = 1400

const WatermarkOverlay = () => {
  const enabled = useWatermarkStore((s) => s.enabled)
  const previewVisible = useWatermarkStore((s) => s.previewVisible)
  const text = useWatermarkStore((s) => s.text)
  const opacity = useWatermarkStore((s) => s.opacity)
  const fontSize = useWatermarkStore((s) => s.fontSize)
  const rotate = useWatermarkStore((s) => s.rotate)
  const gapX = useWatermarkStore((s) => s.gapX)
  const gapY = useWatermarkStore((s) => s.gapY)
  const color = useWatermarkStore((s) => s.color)
  const bold = useWatermarkStore((s) => s.bold)

  const anchors = useMemo(
    () => computeTiledAnchors(OVERLAY_WIDTH, OVERLAY_HEIGHT, gapX, gapY),
    [gapX, gapY]
  )

  if (!shouldDrawWatermark(enabled, text) || !previewVisible) {
    return null
  }

  const label = text.trim()

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden z-10"
      aria-hidden="true"
    >
      <div
        className="absolute top-0 left-1/2 -translate-x-1/2"
        style={{ width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT }}
      >
        {anchors.map((p, i) => (
          <span
            key={`${p.x}-${p.y}-${i}`}
            className="absolute whitespace-nowrap select-none"
            style={{
              left: p.x,
              top: p.y,
              transform: `translate(-50%, -50%) rotate(${rotate}deg)`,
              opacity,
              color,
              fontSize,
              fontWeight: bold ? 700 : 400,
            }}
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

export default WatermarkOverlay
