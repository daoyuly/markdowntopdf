import { create } from 'zustand'

export interface WatermarkSettings {
  enabled: boolean
  text: string
  opacity: number
  fontSize: number
  rotate: number
  gapX: number
  gapY: number
  color: string
  bold: boolean
  previewVisible: boolean
}

export const DEFAULT_WATERMARK_SETTINGS: WatermarkSettings = {
  enabled: false,
  text: '机密',
  opacity: 0.12,
  fontSize: 28,
  rotate: -30,
  gapX: 180,
  gapY: 140,
  color: '#9ca3af',
  bold: false,
  previewVisible: true,
}

const STORAGE_KEY = 'mdp_watermark_settings'

const clampOpacity = (n: number) => Math.min(0.4, Math.max(0.05, n))

const load = (): WatermarkSettings => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_WATERMARK_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<WatermarkSettings>
    return {
      ...DEFAULT_WATERMARK_SETTINGS,
      ...parsed,
      opacity: clampOpacity(
        Number(parsed.opacity ?? DEFAULT_WATERMARK_SETTINGS.opacity)
      ),
    }
  } catch {
    return { ...DEFAULT_WATERMARK_SETTINGS }
  }
}

const persist = (state: WatermarkSettings) => {
  const {
    enabled,
    text,
    opacity,
    fontSize,
    rotate,
    gapX,
    gapY,
    color,
    bold,
    previewVisible,
  } = state
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      enabled,
      text,
      opacity,
      fontSize,
      rotate,
      gapX,
      gapY,
      color,
      bold,
      previewVisible,
    })
  )
}

interface WatermarkState extends WatermarkSettings {
  setEnabled: (v: boolean) => void
  setText: (v: string) => void
  setOpacity: (v: number) => void
  setFontSize: (v: number) => void
  setRotate: (v: number) => void
  setGapX: (v: number) => void
  setGapY: (v: number) => void
  setColor: (v: string) => void
  setBold: (v: boolean) => void
  setPreviewVisible: (v: boolean) => void
  resetToDefaults: () => void
  getSnapshot: () => WatermarkSettings
}

const pickSettings = (s: WatermarkSettings): WatermarkSettings => ({
  enabled: s.enabled,
  text: s.text,
  opacity: s.opacity,
  fontSize: s.fontSize,
  rotate: s.rotate,
  gapX: s.gapX,
  gapY: s.gapY,
  color: s.color,
  bold: s.bold,
  previewVisible: s.previewVisible,
})

export const useWatermarkStore = create<WatermarkState>((set, get) => ({
  ...load(),
  setEnabled: (enabled) =>
    set((s) => {
      const n = { ...pickSettings(s), enabled }
      persist(n)
      return n
    }),
  setText: (text) =>
    set((s) => {
      const n = { ...pickSettings(s), text }
      persist(n)
      return n
    }),
  setOpacity: (opacity) =>
    set((s) => {
      const n = { ...pickSettings(s), opacity: clampOpacity(opacity) }
      persist(n)
      return n
    }),
  setFontSize: (fontSize) =>
    set((s) => {
      const n = { ...pickSettings(s), fontSize }
      persist(n)
      return n
    }),
  setRotate: (rotate) =>
    set((s) => {
      const n = { ...pickSettings(s), rotate }
      persist(n)
      return n
    }),
  setGapX: (gapX) =>
    set((s) => {
      const n = { ...pickSettings(s), gapX }
      persist(n)
      return n
    }),
  setGapY: (gapY) =>
    set((s) => {
      const n = { ...pickSettings(s), gapY }
      persist(n)
      return n
    }),
  setColor: (color) =>
    set((s) => {
      const n = { ...pickSettings(s), color }
      persist(n)
      return n
    }),
  setBold: (bold) =>
    set((s) => {
      const n = { ...pickSettings(s), bold }
      persist(n)
      return n
    }),
  setPreviewVisible: (previewVisible) =>
    set((s) => {
      const n = { ...pickSettings(s), previewVisible }
      persist(n)
      return n
    }),
  resetToDefaults: () => {
    const n = { ...DEFAULT_WATERMARK_SETTINGS }
    persist(n)
    set(n)
  },
  getSnapshot: () => pickSettings(get()),
}))
