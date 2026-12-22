import assert from 'node:assert/strict'
import {
  buildTextPdfWatermark,
  hexToRgba,
  KATEX_FONT_FILES,
  needsFullFontCoverage,
  parseKatexFontFile,
  TEXT_PDF_CJK_FONT_FAMILY,
} from './textPdfOptions'
import type { WatermarkSettings } from '../stores/watermarkStore'

const defaults: WatermarkSettings = {
  enabled: true,
  text: '机密',
  opacity: 0.12,
  fontSize: 28,
  rotate: -30,
  gapX: 180,
  gapY: 140,
  color: '#9ca3af',
  bold: false,
  previewVisible: true,
}

assert.equal(hexToRgba('#9ca3af', 0.12), 'rgba(156, 163, 175, 0.12)')
assert.equal(hexToRgba('#fff', 0.9), 'rgba(255, 255, 255, 0.4)', 'opacity is clamped to 0.4')
assert.equal(hexToRgba('not-a-colour', 0.12), 'rgba(156, 163, 175, 0.12)')

const watermark = buildTextPdfWatermark(defaults)
assert.deepEqual(watermark, {
  text: '机密',
  color: 'rgba(156, 163, 175, 0.12)',
  fontFamily: TEXT_PDF_CJK_FONT_FAMILY,
  fontSize: 28,
  fontWeight: 400,
  angle: -30,
  spacing: [180, 140],
  layer: 'over',
})

assert.equal(buildTextPdfWatermark({ ...defaults, enabled: false }), undefined)
assert.equal(buildTextPdfWatermark({ ...defaults, text: '   ' }), undefined)
assert.equal(buildTextPdfWatermark({ ...defaults, text: '  internal ', bold: true })?.text, 'internal')
assert.equal(buildTextPdfWatermark({ ...defaults, bold: true })?.fontWeight, 700)

assert.deepEqual(parseKatexFontFile('KaTeX_Main-Regular.ttf'), {
  fontFamily: 'KaTeX_Main',
  fontWeight: 400,
  fontStyle: 'normal',
})
assert.deepEqual(parseKatexFontFile('KaTeX_Main-BoldItalic.ttf'), {
  fontFamily: 'KaTeX_Main',
  fontWeight: 700,
  fontStyle: 'italic',
})
assert.equal(parseKatexFontFile('not-a-font.ttf'), null)
for (const file of KATEX_FONT_FILES) {
  assert.ok(parseKatexFontFile(file), `${file} should parse into a font face`)
}

console.log('text PDF option tests passed')

// Font-tier selection: the small Common subset handles regular Chinese text,
// while characters that only exist in the complete fonts trigger the fallback.
assert.equal(needsFullFontCoverage('你好，世界！'), false)
assert.equal(needsFullFontCoverage('Hello 123'), false)
assert.equal(needsFullFontCoverage('浏览器 + ASCII ! ^'), false)
assert.equal(needsFullFontCoverage('龘靐'), true)
assert.equal(needsFullFontCoverage('↩'), false, 'characters in neither font do not trigger the big fonts')

console.log('font coverage tests passed')
