import assert from 'node:assert/strict'
import {
  DEFAULT_SLIDE_THEME,
  getSavedSlideTheme,
  isSlideThemeId,
  saveSlideTheme,
  SLIDE_THEME_STORAGE_KEY,
  SLIDE_THEMES,
} from './slideThemes'

assert.equal(SLIDE_THEMES.length, 5)
assert.equal(new Set(SLIDE_THEMES.map((theme) => theme.id)).size, 5)
assert.ok(SLIDE_THEMES.every((theme) => theme.swatches.length === 3))
assert.ok(SLIDE_THEMES.every((theme) => theme.nameKey.startsWith('slides.theme')))
assert.equal(isSlideThemeId('midnight'), true)
assert.equal(isSlideThemeId('unknown'), false)
assert.equal(isSlideThemeId(null), false)

const data = new Map<string, string>()
const storage = {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => void data.set(key, value),
}
assert.equal(getSavedSlideTheme(storage), DEFAULT_SLIDE_THEME)
assert.equal(saveSlideTheme('aurora', storage), undefined)
assert.equal(data.get(SLIDE_THEME_STORAGE_KEY), 'aurora')
assert.equal(getSavedSlideTheme(storage), 'aurora')
data.set(SLIDE_THEME_STORAGE_KEY, 'not-a-theme')
assert.equal(getSavedSlideTheme(storage), DEFAULT_SLIDE_THEME)
assert.equal(getSavedSlideTheme({ getItem: () => { throw new Error('denied') }, setItem: () => {} }), DEFAULT_SLIDE_THEME)
assert.doesNotThrow(() => saveSlideTheme('paper', { getItem: () => null, setItem: () => { throw new Error('quota') } }))

console.log('slide theme tests passed')
