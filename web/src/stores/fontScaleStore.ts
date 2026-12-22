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
 * Publish the editor font scale as a CSS custom property. Only the CodeMirror
 * editor reads it — the rest of the UI and the Markdown preview stay put.
 */
export const EDITOR_FONT_SCALE_VAR = '--mdp-editor-font-scale'

export const applyFontScale = (scale: number) => {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const valid = clamp(scale)
  root.style.setProperty(EDITOR_FONT_SCALE_VAR, String(valid))
  root.dataset.editorFontScale = String(valid)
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
