import assert from 'node:assert/strict'

const memory = new Map<string, string>()

const editorScaleVars = new Map<string, string>()

Object.defineProperty(globalThis, 'document', {
  value: {
    documentElement: {
      style: {
        fontSize: '',
        setProperty: (name: string, value: string) => editorScaleVars.set(name, value),
      },
      dataset: {} as Record<string, string>,
    },
  },
  configurable: true,
})

Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value)
    },
    removeItem: (key: string) => {
      memory.delete(key)
    },
  },
  configurable: true,
})

const {
  useFontScaleStore,
  clampFontScale,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_STORAGE_KEY,
} = await import('./fontScaleStore')

assert.equal(useFontScaleStore.getState().scale, 1, 'default scale is 100%')
useFontScaleStore.getState().increase()
assert.equal(useFontScaleStore.getState().scale, 1.1)
assert.equal(localStorage.getItem(FONT_SCALE_STORAGE_KEY), '1.1')
assert.equal(editorScaleVars.get('--mdp-editor-font-scale'), '1.1', 'scale is published as an editor-only CSS variable')
assert.equal(document.documentElement.style.fontSize, '', 'root font-size stays untouched')
useFontScaleStore.getState().decrease()
useFontScaleStore.getState().decrease()
assert.equal(useFontScaleStore.getState().scale, 0.9)
assert.equal(clampFontScale(99), FONT_SCALE_MAX)
assert.equal(clampFontScale(-1), FONT_SCALE_MIN)
assert.equal(clampFontScale(Number.NaN), 1)

for (let index = 0; index < 50; index += 1) useFontScaleStore.getState().increase()
assert.equal(useFontScaleStore.getState().scale, FONT_SCALE_MAX)
for (let index = 0; index < 50; index += 1) useFontScaleStore.getState().decrease()
assert.equal(useFontScaleStore.getState().scale, FONT_SCALE_MIN)
useFontScaleStore.getState().reset()
assert.equal(useFontScaleStore.getState().scale, 1)
assert.equal(localStorage.getItem(FONT_SCALE_STORAGE_KEY), '1')

console.log('font scale tests passed')
