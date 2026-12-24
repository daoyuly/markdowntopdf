import assert from 'node:assert/strict'
import { shouldConvertClipboardHtml } from './clipboardPaste'

assert.equal(shouldConvertClipboardHtml(''), false)
assert.equal(shouldConvertClipboardHtml('   '), false)
assert.equal(shouldConvertClipboardHtml('<meta charset="utf-8"><span>plain **markdown**</span>'), false)
assert.equal(shouldConvertClipboardHtml('<p>paragraph</p>'), true)
assert.equal(shouldConvertClipboardHtml('<strong>bold</strong>'), true)
assert.equal(shouldConvertClipboardHtml('<ul><li>item</li></ul>'), true)
assert.equal(shouldConvertClipboardHtml('<table><tr><td>1</td></tr></table>'), true)
assert.equal(shouldConvertClipboardHtml('<pre><code>const x = 1</code></pre>'), true)
const diagram = '```mermaid\nflowchart TB\nUser["用户"] --> Personal["Muse"]\n```'
assert.equal(shouldConvertClipboardHtml(`<pre><code>${diagram}</code></pre>`, diagram), false)
assert.equal(shouldConvertClipboardHtml('<div>chart</div>', '# Title\r\n\r\n' + diagram), false)
assert.equal(shouldConvertClipboardHtml('<p>mermaid</p>', 'An example of ```mermaid'), true)
assert.equal(shouldConvertClipboardHtml('<span style="font-weight:700">bold</span>'), true)
assert.equal(shouldConvertClipboardHtml("<p style='mso-list:l0 level1 lfo1'>item</p>"), true)
assert.equal(shouldConvertClipboardHtml('<script>alert(1)</script>'), false)

console.log('clipboard paste detection tests passed')
