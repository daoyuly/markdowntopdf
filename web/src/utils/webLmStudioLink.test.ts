import assert from 'node:assert/strict'
import {
  buildWebLmStudioUrl,
  chooseWebLmStudioTarget,
  isWebLmStudioBridgeMessage,
  WEB_LMSTUDIO_CHANNEL,
} from './webLmStudioLink'

assert.equal(WEB_LMSTUDIO_CHANNEL, 'mdp:web-lmstudio')
assert.equal(
  buildWebLmStudioUrl('session 1', { origin: 'https://example.test', baseUrl: '/' }),
  'https://example.test/web-lmstudio/index.html?session=session%201'
)
assert.equal(
  buildWebLmStudioUrl('abc', { origin: 'https://example.test', baseUrl: '/docs/' }),
  'https://example.test/docs/web-lmstudio/index.html?session=abc'
)
assert.equal(
  buildWebLmStudioUrl('a b', { origin: 'https://example.test', editorId: 'tab-1' }),
  'https://example.test/web-lmstudio/index.html?session=a%20b&editor=tab-1'
)
assert.deepEqual(chooseWebLmStudioTarget('whole document', 'chosen passage', 6, 20), {
  scope: 'selection',
  text: 'chosen passage',
  from: 6,
  to: 20,
})
assert.deepEqual(chooseWebLmStudioTarget('whole document', '   \n', 6, 9), {
  scope: 'document',
  text: 'whole document',
  from: 0,
  to: 'whole document'.length,
})
assert.deepEqual(chooseWebLmStudioTarget('', '', 0, 0), {
  scope: 'document',
  text: '',
  from: 0,
  to: 0,
})
assert.equal(isWebLmStudioBridgeMessage({ type: 'context.request', sessionId: 'a', editorId: 'e' }), true)
assert.equal(isWebLmStudioBridgeMessage({ type: 'apply.result', requestId: 'r', ok: true }), true)
assert.equal(isWebLmStudioBridgeMessage({ type: 'unrelated' }), false)
assert.equal(isWebLmStudioBridgeMessage(null), false)

console.log('webLmStudioLink tests passed')
