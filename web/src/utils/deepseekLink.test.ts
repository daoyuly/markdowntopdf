import assert from 'node:assert/strict'
import {
  buildDeepSeekUrl,
  DEEPSEEK_CHAT_URL,
  DEEPSEEK_MAX_URL_LENGTH,
  isDeepSeekUrlWithinLimit,
  resolveDeepSeekText,
} from './deepseekLink'

assert.equal(buildDeepSeekUrl('Hello 世界'), 'https://chat.deepseek.com/?q=Hello%20%E4%B8%96%E7%95%8C')
assert.ok(buildDeepSeekUrl('a & b').includes('a%20%26%20b'))
assert.equal(resolveDeepSeekText('  chosen passage \n', 'full doc'), '  chosen passage \n')
assert.equal(resolveDeepSeekText('   \n', 'full doc'), 'full doc')
assert.equal(resolveDeepSeekText('', ''), '')

assert.equal(isDeepSeekUrlWithinLimit('a'.repeat(DEEPSEEK_MAX_URL_LENGTH - buildDeepSeekUrl('').length)), true)
assert.equal(isDeepSeekUrlWithinLimit('a'.repeat(DEEPSEEK_MAX_URL_LENGTH)), false)
assert.ok(buildDeepSeekUrl('test').startsWith(`${DEEPSEEK_CHAT_URL}?q=`))

console.log('DeepSeek link tests passed')
