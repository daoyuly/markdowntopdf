import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useWatermarkStore } from '../stores/watermarkStore'
import { computeTiledAnchors, shouldDrawWatermark } from '../utils/watermarkLayout'

const EMPTY_SIZE = { width: 0, height: 0 }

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
  const active = shouldDrawWatermark(enabled, text) && previewVisible
  const overlayRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(EMPTY_SIZE)

  // The overlay fills the full preview document, not one viewport. Measure the
  // actual content box so its tiled anchors reach every scrolled screen.
  useLayoutEffect(() => {
    if (!active) return undefined
    const node = overlayRef.current
    if (!node) return undefined
    const update = () => {
      const width = node.clientWidth
      const height = node.clientHeight
      setSize((previous) =>
        previous.width === width && previous.height === height
          ? previous
          : { width, height }
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [active])

  const anchors = useMemo(
    () => (active ? computeTiledAnchors(size.width, size.height, gapX, gapY) : []),
    [active, size.width, size.height, gapX, gapY]
  )

  if (!active) {
    return null
  }

  const label = text.trim()

  return (
    <div
      ref={overlayRef}
      data-watermark-overlay
      className="pointer-events-none absolute inset-0 overflow-hidden z-10"
      aria-hidden="true"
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
  )
}

export default WatermarkOverlay
