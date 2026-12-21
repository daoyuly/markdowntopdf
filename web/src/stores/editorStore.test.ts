import assert from 'node:assert/strict'

const memory = new Map<string, string>()
let failWrites = false

const fakeStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (failWrites) {
      const error = new Error('quota')
      error.name = 'QuotaExceededError'
      throw error
    }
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

const { useEditorStore, flushWorkspaceSave } = await import('./editorStore')
const { WORKSPACE_STORAGE_KEY, parseWorkspace, DEFAULT_DOCUMENT_TITLE } = await import(
  '../utils/localDocuments'
)

const current = () => useEditorStore.getState()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// A fresh workspace starts with the sample document.
assert.equal(current().documents.length, 1)
assert.equal(current().documentName, 'Markdown to PDF')
const initialId = current().activeDocumentId

// New documents become active and get unique untitled names.
const docA = current().addDocument()
assert.notEqual(docA, initialId)
assert.equal(current().documents.length, 2)
assert.equal(current().content, '')
assert.equal(current().documentName, DEFAULT_DOCUMENT_TITLE)
const docB = current().addDocument()
assert.equal(current().documentName, `${DEFAULT_DOCUMENT_TITLE} 2`)

// Editing updates the active document and the pending save state.
current().setContent('# Hello')
current().setDocumentName('My note')
assert.equal(current().saveStatus, 'saving')
assert.equal(current().documents.find((doc) => doc.id === docB)?.content, '# Hello')
assert.equal(current().documents.find((doc) => doc.id === docB)?.title, 'My note')

// Debounced autosave writes the workspace to localStorage.
await sleep(500)
assert.equal(current().saveStatus, 'saved')
assert.ok(current().savedAt)
let persisted = parseWorkspace(memory.get(WORKSPACE_STORAGE_KEY) ?? null)
assert.equal(persisted?.activeDocumentId, docB)
assert.equal(persisted?.documents.length, 3)
assert.equal(persisted?.documents.find((doc) => doc.id === docB)?.content, '# Hello')

// Switching restores the target document's content.
current().selectDocument(initialId)
assert.equal(current().documentName, 'Markdown to PDF')
assert.notEqual(current().content, '# Hello')
await sleep(500)
persisted = parseWorkspace(memory.get(WORKSPACE_STORAGE_KEY) ?? null)
assert.equal(persisted?.activeDocumentId, initialId)
current().selectDocument(docB)
assert.equal(current().content, '# Hello')

// Deleting the active document activates another existing one.
current().deleteDocument(docB)
assert.ok(current().documents.every((doc) => doc.id !== docB))
assert.ok(current().documents.some((doc) => doc.id === current().activeDocumentId))
flushWorkspaceSave()
persisted = parseWorkspace(memory.get(WORKSPACE_STORAGE_KEY) ?? null)
assert.equal(persisted?.documents.some((doc) => doc.id === docB), false)

// Deleting the last document creates a fresh blank one.
for (const doc of [...current().documents]) current().deleteDocument(doc.id)
assert.equal(current().documents.length, 1)
assert.equal(current().content, '')
assert.equal(current().documentName, DEFAULT_DOCUMENT_TITLE)

// Storage failures are surfaced and later writes recover.
failWrites = true
current().setContent('will fail')
flushWorkspaceSave()
assert.equal(current().saveStatus, 'error')
assert.match(current().saveError ?? '', /空间不足/)
failWrites = false
current().setContent('will succeed')
flushWorkspaceSave()
assert.equal(current().saveStatus, 'saved')
assert.equal(current().saveError, null)

console.log('editorStore tests passed')
