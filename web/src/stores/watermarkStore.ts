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

type StoredWatermarkState = WatermarkSettings & { autoUser: string | null }

const load = (): StoredWatermarkState => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_WATERMARK_SETTINGS, autoUser: null }
    const parsed = JSON.parse(raw) as Partial<WatermarkSettings> & {
      autoUser?: unknown
    }
    return {
      ...DEFAULT_WATERMARK_SETTINGS,
      ...parsed,
      opacity: clampOpacity(
        Number(parsed.opacity ?? DEFAULT_WATERMARK_SETTINGS.opacity)
      ),
      autoUser: typeof parsed.autoUser === 'string' ? parsed.autoUser : null,
    }
  } catch {
    return { ...DEFAULT_WATERMARK_SETTINGS, autoUser: null }
  }
}

const persist = (state: StoredWatermarkState) => {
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
    autoUser,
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
      autoUser,
    })
  )
}

const isDefaultWatermark = (state: WatermarkSettings): boolean => {
  const keys = Object.keys(DEFAULT_WATERMARK_SETTINGS) as Array<
    keyof WatermarkSettings
  >
  return keys.every((key) => state[key] === DEFAULT_WATERMARK_SETTINGS[key])
}

interface WatermarkState extends WatermarkSettings {
  /** 当前水印是否由登录用户的默认水印生成（值为对应用户名） */
  autoUser: string | null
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
  resetToDefaults: (username?: string | null) => void
  syncUserDefault: (username: string | null) => void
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
      const n = { ...pickSettings(s), enabled, autoUser: null }
      persist(n)
      return n
    }),
  setText: (text) =>
    set((s) => {
      const n = { ...pickSettings(s), text, autoUser: null }
      persist(n)
      return n
    }),
  setOpacity: (opacity) =>
    set((s) => {
      const n = { ...pickSettings(s), opacity: clampOpacity(opacity), autoUser: null }
      persist(n)
      return n
    }),
  setFontSize: (fontSize) =>
    set((s) => {
      const n = { ...pickSettings(s), fontSize, autoUser: null }
      persist(n)
      return n
    }),
  setRotate: (rotate) =>
    set((s) => {
      const n = { ...pickSettings(s), rotate, autoUser: null }
      persist(n)
      return n
    }),
  setGapX: (gapX) =>
    set((s) => {
      const n = { ...pickSettings(s), gapX, autoUser: null }
      persist(n)
      return n
    }),
  setGapY: (gapY) =>
    set((s) => {
      const n = { ...pickSettings(s), gapY, autoUser: null }
      persist(n)
      return n
    }),
  setColor: (color) =>
    set((s) => {
      const n = { ...pickSettings(s), color, autoUser: null }
      persist(n)
      return n
    }),
  setBold: (bold) =>
    set((s) => {
      const n = { ...pickSettings(s), bold, autoUser: null }
      persist(n)
      return n
    }),
  setPreviewVisible: (previewVisible) =>
    set((s) => {
      const n = { ...pickSettings(s), previewVisible, autoUser: null }
      persist(n)
      return n
    }),
  resetToDefaults: (username = null) => {
    const n: StoredWatermarkState = username
      ? {
          ...DEFAULT_WATERMARK_SETTINGS,
          enabled: true,
          text: username,
          autoUser: username,
        }
      : { ...DEFAULT_WATERMARK_SETTINGS, autoUser: null }
    persist(n)
    set(n)
  },
  syncUserDefault: (username) => {
    const state = get()
    if (username) {
      if (state.autoUser === username) return
      if (state.autoUser !== null || isDefaultWatermark(state)) {
        const n: StoredWatermarkState = {
          ...pickSettings(state),
          enabled: true,
          text: username,
          autoUser: username,
        }
        persist(n)
        set(n)
      }
      return
    }
    if (state.autoUser !== null) {
      const n: StoredWatermarkState = {
        ...DEFAULT_WATERMARK_SETTINGS,
        autoUser: null,
      }
      persist(n)
      set(n)
    }
  },
  getSnapshot: () => pickSettings(get()),
}))
