/**
 * Built-in presentation themes. The ids are also CSS class suffixes:
 * `slides-theme-<id>`; colours live in `index.css` next to the slide rules.
 */
export const SLIDE_THEMES = [
  { id: 'classic', nameKey: 'slides.themeClassic', swatches: ['#ffffff', '#111827', '#2563eb'] },
  { id: 'midnight', nameKey: 'slides.themeMidnight', swatches: ['#0b1220', '#f8fafc', '#60a5fa'] },
  { id: 'paper', nameKey: 'slides.themePaper', swatches: ['#f6efe2', '#3a2f24', '#b45309'] },
  { id: 'mint', nameKey: 'slides.themeMint', swatches: ['#ecfdf5', '#064e3b', '#059669'] },
  { id: 'aurora', nameKey: 'slides.themeAurora', swatches: ['#160f35', '#f7f4ff', '#67e8f9'] },
] as const

export type SlideThemeId = (typeof SLIDE_THEMES)[number]['id']

export const DEFAULT_SLIDE_THEME: SlideThemeId = 'classic'
export const SLIDE_THEME_STORAGE_KEY = 'mdp_slides_theme_v1'

export const isSlideThemeId = (value: string | null | undefined): value is SlideThemeId =>
  Boolean(value && SLIDE_THEMES.some((theme) => theme.id === value))

type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>

const resolveStorage = (storage?: ThemeStorage): ThemeStorage | null => {
  if (storage) return storage
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export const getSavedSlideTheme = (storage?: ThemeStorage): SlideThemeId => {
  try {
    const value = resolveStorage(storage)?.getItem(SLIDE_THEME_STORAGE_KEY)
    return isSlideThemeId(value) ? value : DEFAULT_SLIDE_THEME
  } catch {
    return DEFAULT_SLIDE_THEME
  }
}

export const saveSlideTheme = (theme: SlideThemeId, storage?: ThemeStorage): void => {
  if (!isSlideThemeId(theme)) return
  try {
    resolveStorage(storage)?.setItem(SLIDE_THEME_STORAGE_KEY, theme)
  } catch {
    // The theme still applies for this presentation; persistence is optional.
  }
}
