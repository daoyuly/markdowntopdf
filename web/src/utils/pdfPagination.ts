/**
 * Pack block heights into pages without exceeding maxPageHeight.
 * Oversized single blocks occupy their own page (caller may canvas-slice them).
 *
 * When keepWithNext[i] is true (e.g. headings), block i will not be left as the
 * last item on a page if the following block can move with it.
 */
export function packBlocksIntoPages(
  blockHeights: number[],
  maxPageHeight: number,
  keepWithNext: boolean[] = []
): number[][] {
  if (maxPageHeight <= 0) {
    throw new Error('maxPageHeight must be positive')
  }

  const pages: number[][] = []
  let current: number[] = []
  let used = 0

  const flush = () => {
    if (current.length === 0) return
    pages.push(current)
    current = []
    used = 0
  }

  const heightAt = (index: number) => Math.max(0, blockHeights[index] ?? 0)

  for (let index = 0; index < blockHeights.length; index += 1) {
    const height = heightAt(index)

    // If this block is "keep with next", try to place it together with the next one
    if (keepWithNext[index] && index + 1 < blockHeights.length) {
      const pairHeight = height + heightAt(index + 1)
      if (pairHeight <= maxPageHeight) {
        if (current.length > 0 && used + pairHeight > maxPageHeight) {
          flush()
        }
        current.push(index, index + 1)
        used += pairHeight
        if (current.length === 2 && used > maxPageHeight) {
          // unreachable when pairHeight <= max, but keep structure safe
          flush()
        }
        index += 1
        continue
      }
    }

    if (current.length > 0 && used + height > maxPageHeight) {
      flush()
    }

    current.push(index)
    used += height

    // Single block taller than a page: isolate it immediately
    if (current.length === 1 && height > maxPageHeight) {
      flush()
    }
  }

  flush()
  return pages
}

/**
 * Prefer a break that lands on a block boundary, then a white row, else idealBreak.
 * Scans upward from idealBreak within searchRange.
 */
export function findPreferableBreakY(
  isRowMostlyWhite: (y: number) => boolean,
  startY: number,
  idealBreak: number,
  searchRange: number,
  preferredBreaks: number[] = []
): number {
  const minY = Math.max(startY + 1, idealBreak - searchRange)

  // Prefer the lowest block-boundary candidate that still fits on this page
  let bestPreferred = -1
  for (const candidate of preferredBreaks) {
    if (candidate > startY && candidate <= idealBreak && candidate >= minY) {
      if (candidate > bestPreferred) {
        bestPreferred = candidate
      }
    }
  }
  if (bestPreferred > startY) {
    return bestPreferred
  }

  for (let y = idealBreak; y >= minY; y -= 1) {
    if (isRowMostlyWhite(y)) {
      return y
    }
  }
  return idealBreak
}

/**
 * Vertical start offsets for canvas page slices (always includes 0).
 */
export function computeCanvasSliceStarts(
  canvasHeight: number,
  pageHeightPx: number,
  isRowMostlyWhite: (y: number) => boolean,
  searchRange = 48,
  preferredBreaks: number[] = []
): number[] {
  if (canvasHeight <= 0 || pageHeightPx <= 0) {
    return [0]
  }
  if (canvasHeight <= pageHeightPx) {
    return [0]
  }

  const starts: number[] = [0]
  let y = 0

  while (y + pageHeightPx < canvasHeight) {
    const ideal = y + pageHeightPx
    const breakY = findPreferableBreakY(
      isRowMostlyWhite,
      y,
      ideal,
      searchRange,
      preferredBreaks
    )
    // Guarantee forward progress even if no white row is found
    const next = Math.max(
      y + Math.floor(pageHeightPx * 0.5),
      Math.min(breakY, canvasHeight - 1)
    )
    if (next <= y) {
      break
    }
    starts.push(next)
    y = next
  }

  return starts
}
