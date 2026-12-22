import assert from 'node:assert/strict'
import {
  toggleBullet,
  toggleHeading,
  toggleOrderedList,
  toggleQuote,
} from './markdownLineTools'

assert.equal(toggleHeading('hello', 1), '# hello')
assert.equal(toggleHeading('# hello', 1), 'hello', 'same-level heading toggles off')
assert.equal(toggleHeading('## hello', 1), '# hello', 'switches heading level instead of nesting')
assert.equal(toggleHeading('# hello', 2), '## hello')
assert.equal(toggleHeading('hello', 3), '### hello')

assert.equal(toggleQuote('hello'), '> hello')
assert.equal(toggleQuote('> hello'), 'hello')
assert.equal(toggleQuote('   '), '   ')

assert.equal(toggleBullet('hello'), '- hello')
assert.equal(toggleBullet('- hello'), 'hello')
assert.equal(toggleBullet('1. hello'), '- hello')

assert.deepEqual(toggleOrderedList(['alpha', 'beta']), ['1. alpha', '2. beta'])
assert.deepEqual(toggleOrderedList(['1. alpha', '2. beta']), ['alpha', 'beta'])
assert.deepEqual(toggleOrderedList(['- alpha', 'beta']), ['1. alpha', '2. beta'])
assert.deepEqual(toggleOrderedList(['7. alpha', '9. beta']), ['alpha', 'beta'])

console.log('markdown line tool tests passed')
