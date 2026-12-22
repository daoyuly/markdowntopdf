import { create } from 'zustand'

export const FONT_SCALE_STORAGE_KEY = 'mdp_font_scale'
export const FONT_SCALE_MIN = 0.8
export const FONT_SCALE_MAX = 2
export const FONT_SCALE_STEP = 0.1
export const DEFAULT_FONT_SCALE = 1

const clamp = (value: number): number => {
  if (!Number.isFinite(value)) return DEFAULT_FONT_SCALE
  const bounded = Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, value))
  return Math.round(bounded * 100) / 100
}

export const clampFontScale = clamp

const load = (): number => {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_FONT_SCALE
    const raw = localStorage.getItem(FONT_SCALE_STORAGE_KEY)
    return raw === null ? DEFAULT_FONT_SCALE : clamp(Number(raw))
  } catch {
    return DEFAULT_FONT_SCALE
  }
}

const persist = (scale: number) => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FONT_SCALE_STORAGE_KEY, String(scale))
    }
  } catch {
    // A full/unavailable localStorage must not break the font-size control.
  }
}

/**
 * Apply the UI font scale to the root element. Use a percentage rather than a
 * pixel value so the user's browser default font size remains the baseline.
 * All rem-based Tailwind text (and the editor font) scales with it.
 */
export const applyFontScale = (scale: number) => {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const valid = clamp(scale)
  root.style.fontSize = valid === DEFAULT_FONT_SCALE ? '' : `${Math.round(valid * 100)}%`
  root.dataset.fontScale = String(valid)
}

interface FontScaleState {
  scale: number
  increase: () => void
  decrease: () => void
  reset: () => void
}

const setScale = (nextScale: number) => {
  const next = clamp(nextScale)
  persist(next)
  applyFontScale(next)
  return next
}

export const useFontScaleStore = create<FontScaleState>((set, get) => ({
  scale: load(),
  increase: () => {
    const next = setScale(get().scale + FONT_SCALE_STEP)
    set({ scale: next })
  },
  decrease: () => {
    const next = setScale(get().scale - FONT_SCALE_STEP)
    set({ scale: next })
  },
  reset: () => {
    const next = setScale(DEFAULT_FONT_SCALE)
    set({ scale: next })
  },
}))

/** Run an operation (like PDF export) with the UI font scale temporarily off. */
export const withNeutralFontScale = async <T>(task: () => Promise<T>): Promise<T> => {
  if (typeof document === 'undefined') return task()
  const root = document.documentElement
  const previous = root.style.fontSize
  root.style.fontSize = ''
  try {
    return await task()
  } finally {
    root.style.fontSize = previous
  }
}
