import assert from 'node:assert/strict'
import {
  DEFAULT_DOCUMENT_TITLE,
  createLocalDocument,
  formatClockTime,
  formatDocumentTime,
  nextUntitledTitle,
  normalizeWorkspace,
  parseWorkspace,
  serializeWorkspace,
} from './localDocuments'

{
  const created = createLocalDocument({ now: 1000 })
  assert.equal(created.title, DEFAULT_DOCUMENT_TITLE)
  assert.equal(created.content, '')
  assert.equal(created.createdAt, 1000)
  assert.equal(created.updatedAt, 1000)
  assert.ok(created.id.length > 0)
  assert.notEqual(createLocalDocument().id, createLocalDocument().id)
}

{
  assert.equal(createLocalDocument({ title: '   ' }).title, DEFAULT_DOCUMENT_TITLE)
  assert.equal(createLocalDocument({ title: 'My note' }).title, 'My note')
}

{
  assert.equal(nextUntitledTitle([]), '未命名文档')
  assert.equal(nextUntitledTitle(['未命名文档']), '未命名文档 2')
  assert.equal(nextUntitledTitle(['未命名文档', '未命名文档 2']), '未命名文档 3')
  assert.equal(nextUntitledTitle(['未命名文档 2']), '未命名文档')
  assert.equal(nextUntitledTitle(['Notes'], 'Notes'), 'Notes 2')
}

assert.equal(parseWorkspace(null), null)
assert.equal(parseWorkspace(''), null)
assert.equal(parseWorkspace('{broken'), null)
assert.equal(parseWorkspace('[]'), null)
assert.equal(normalizeWorkspace({ documents: [] }), null)

{
  const normalized = normalizeWorkspace({
    documents: [
      { id: 'a', title: 42, content: 'one', createdAt: 'bad' },
      { id: 'a', content: 'duplicate' },
      { id: 'b', content: 'two' },
      null,
    ],
    activeDocumentId: 'missing',
  })
  assert.ok(normalized)
  assert.deepEqual(
    normalized.documents.map((doc) => doc.id),
    ['a', 'b']
  )
  assert.equal(normalized.documents[0].title, DEFAULT_DOCUMENT_TITLE)
  assert.ok(Number.isFinite(normalized.documents[0].createdAt))
  assert.equal(normalized.activeDocumentId, 'a')

  const activePreserved = normalizeWorkspace({
    documents: [
      { id: 'a', content: 'one' },
      { id: 'b', content: 'two' },
    ],
    activeDocumentId: 'b',
  })
  assert.equal(activePreserved?.activeDocumentId, 'b')
}

{
  const workspace = {
    documents: [createLocalDocument({ title: 'Round trip', content: '# hi', now: 123 })],
    activeDocumentId: 'round-trip',
  }
  workspace.activeDocumentId = workspace.documents[0].id
  const roundTripped = parseWorkspace(serializeWorkspace(workspace))
  assert.deepEqual(roundTripped, workspace)
}

{
  const now = new Date(2026, 11, 21, 12, 0, 0).getTime()
  const zhRelative = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' })
  assert.equal(formatDocumentTime(now - 30_000, now), zhRelative.format(0, 'second'))
  assert.equal(formatDocumentTime(now - 5 * 60_000, now), zhRelative.format(-5, 'minute'))
  assert.equal(
    formatDocumentTime(new Date(2026, 11, 21, 9, 5, 0).getTime(), now),
    new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(
      new Date(2026, 11, 21, 9, 5, 0)
    )
  )
  assert.equal(formatDocumentTime(new Date(2026, 0, 2, 9, 5, 0).getTime(), now), '1月2日')
  assert.equal(
    formatDocumentTime(new Date(2025, 11, 30, 9, 5, 0).getTime(), now),
    '2025年12月30日'
  )
  assert.equal(
    formatDocumentTime(now - 5 * 60_000, now, 'en-US'),
    new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' }).format(-5, 'minute')
  )
  assert.equal(formatDocumentTime(Number.NaN, now), '')
}

assert.equal(formatClockTime(new Date(2026, 0, 2, 9, 5, 0).getTime()), '09:05')

console.log('localDocuments tests passed')
