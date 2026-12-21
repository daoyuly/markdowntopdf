import assert from 'node:assert/strict'

const memory = new Map<string, string>()

const fakeStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memory.set(key, value)
  },
  removeItem: (key: string) => {
    memory.delete(key)
  },
  clear: () => {
    memory.clear()
  },
  key: (index: number) => Array.from(memory.keys())[index] ?? null,
  get length() {
    return memory.size
  },
}

Object.defineProperty(globalThis, 'localStorage', {
  value: fakeStorage,
  configurable: true,
})

const { useWatermarkStore, DEFAULT_WATERMARK_SETTINGS } = await import(
  './watermarkStore'
)

const current = () => useWatermarkStore.getState()
const saved = () =>
  JSON.parse(memory.get('mdp_watermark_settings') ?? 'null') as Record<
    string,
    unknown
  >

// A fresh visitor starts without a watermark.
assert.equal(current().enabled, false)
assert.equal(current().text, '机密')
assert.equal(current().autoUser, null)

// A logged-in user gets a watermark with their username by default.
current().syncUserDefault('alice')
assert.equal(current().enabled, true)
assert.equal(current().text, 'alice')
assert.equal(current().autoUser, 'alice')
assert.equal(saved().text, 'alice')
assert.equal(saved().autoUser, 'alice')

// Syncing the same user is a no-op.
const before = JSON.stringify(saved())
current().syncUserDefault('alice')
assert.equal(JSON.stringify(saved()), before)

// Another account takes over the automatic username watermark.
current().syncUserDefault('bob')
assert.equal(current().enabled, true)
assert.equal(current().text, 'bob')
assert.equal(current().autoUser, 'bob')

// Logging out removes an automatic username watermark.
current().syncUserDefault(null)
assert.equal(current().enabled, false)
assert.equal(current().text, DEFAULT_WATERMARK_SETTINGS.text)
assert.equal(current().autoUser, null)

// A manually changed watermark is preserved across logins and logouts.
current().syncUserDefault('alice')
current().setColor('#123456')
assert.equal(current().autoUser, null)
assert.equal(current().text, 'alice')
current().syncUserDefault('alice')
assert.equal(current().color, '#123456')
current().syncUserDefault(null)
assert.equal(current().color, '#123456')
assert.equal(current().enabled, true)

// Resetting while logged in restores the username watermark.
current().resetToDefaults('bob')
assert.equal(current().enabled, true)
assert.equal(current().text, 'bob')
assert.equal(current().autoUser, 'bob')
assert.equal(current().color, DEFAULT_WATERMARK_SETTINGS.color)

// Resetting while logged out restores the regular default.
current().resetToDefaults()
assert.equal(current().enabled, false)
assert.equal(current().text, DEFAULT_WATERMARK_SETTINGS.text)
assert.equal(current().autoUser, null)

// Explicitly disabling a username watermark is respected on reload sync.
current().syncUserDefault('alice')
current().setEnabled(false)
assert.equal(current().autoUser, null)
current().syncUserDefault('alice')
assert.equal(current().enabled, false)

console.log('watermarkStore tests passed')
