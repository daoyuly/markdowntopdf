export type Anchor = { x: number; y: number }

/** Grid anchors covering the page with one-cell padding for rotation overhang. */
export function computeTiledAnchors(
  width: number,
  height: number,
  gapX: number,
  gapY: number
): Anchor[] {
  const gx = Math.max(40, gapX)
  const gy = Math.max(40, gapY)
  const anchors: Anchor[] = []
  for (let y = -gy; y <= height + gy; y += gy) {
    for (let x = -gx; x <= width + gx; x += gx) {
      anchors.push({ x, y })
    }
  }
  return anchors
}

export function shouldDrawWatermark(enabled: boolean, text: string): boolean {
  return enabled && text.trim().length > 0
}
