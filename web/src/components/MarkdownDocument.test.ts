import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import i18next from 'i18next'
import { initReactI18next, I18nextProvider } from 'react-i18next'
import MarkdownDocument from './MarkdownDocument'

i18next.use(initReactI18next).init({
  lng: 'en',
  fallbackLng: 'en',
  resources: {
    en: {
      translation: {
        markdown: { empty: 'Empty', diagramError: 'Diagram error' },
        drawing: { editFromDocument: 'Edit drawing' },
      },
    },
  },
  interpolation: { escapeValue: false },
  initImmediate: false,
})

const content = [
  '# Overview',
  '',
  'Go [to the overview](#overview).',
  '',
  'Inline $x^2$ math and display math:',
  '',
  '$$',
  'a^2 + b^2 = c^2',
  '$$',
  '',
  '```latex',
  '\\int_0^1 x^2 dx = \\frac{1}{3}',
  '```',
  '',
  '```math',
  '\\sum_{i=1}^n i = \\frac{n(n+1)}{2}',
  '```',
  '',
  '```js',
  'const answer = 42',
  '```',
  '',
  '| Left | Center | Right |',
  '|:-----|:------:|------:|',
  '| a | b | c |',
  '',
  '- [x] done task',
  '- [ ] todo task',
  '',
  'Version 2<sup>nd</sup> and <kbd>Ctrl</kbd>.',
  '',
  '<!-- hidden comment -->',
  '',
  '<script>window.__xss = true</script>',
  '<img src="x.png" alt="probe" onerror="window.__xss = true">',
  '',
  '```mermaid',
  'flowchart LR',
  '  A --> B',
  '```',
  '',
  '![drawing](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+2o4Z7wAAAABJRU5ErkJggg==)',
  '![photo](data:image/jpeg;base64,AAAA)',
  '![svg probe](data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxzY3JpcHQ+YWxlcnQoMSk8L3NjcmlwdD48L3N2Zz4=)',
].join('\n')

const html = renderToStaticMarkup(
  createElement(
    I18nextProvider,
    { i18n: i18next },
    createElement(MarkdownDocument, { content })
  )
)

assert.match(html, /id="overview"/, 'headings receive slug ids')
assert.match(html, /href="#overview"/, 'internal anchor link kept')
assert.doesNotMatch(html, /target="_blank"[^>]*href="#overview"/, 'internal anchor has no new-tab target')
assert.match(html, /class="katex"/, 'inline math rendered with KaTeX')
assert.match(html, /class="katex-display"/, 'display math rendered with KaTeX')
assert.match(html, /katex-display[\s\S]*\\(int|frac|sqrt)/, 'latex fence parsed as display math')
assert.match(html, /katex-display[\s\S]*\\sum/, 'math fence parsed as display math')
assert.match(html, /class="[^"]*hljs[^"]*"/, 'code block highlighted')
assert.match(html, /class="[^"]*hljs-keyword[^"]*"/, 'highlight.js token classes emitted')
assert.match(html, /data-mermaid-state="loading"/, 'mermaid code block is replaced by the diagram component')

assert.match(html, /<sup[^>]*>nd<\/sup>/, 'inline sup HTML rendered')
assert.match(html, /<kbd[^>]*>Ctrl<\/kbd>/, 'inline kbd HTML rendered')
assert.doesNotMatch(html, /hidden comment/, 'HTML comments are omitted')
assert.doesNotMatch(html, /<script/, 'script HTML is sanitized out')
assert.doesNotMatch(html, /onerror/i, 'event handler attributes are sanitized out')
assert.match(html, /text-align:center/i, 'table column alignment is preserved')
assert.match(html, /type="checkbox"[^>]*checked=""/, 'task list checkbox is checked')
assert.match(html, /<ul class="list-none/, 'task list uses the no-bullet layout')
assert.match(html, /src="data:image\/png;base64,/, 'drawing PNG data URL is allowed')
assert.match(html, /src="data:image\/jpeg;base64,AAAA"/, 'pasted JPEG data URLs are allowed')
assert.doesNotMatch(html, /data:image\/svg\+xml/, 'SVG data image URLs are blocked')

const chart = [
  'flowchart TB',
  '    User["用户"]',
  '',
  '    Personal["Personal Intelligence<br/>个人助理与长期关系 · Muse"]',
  '    User --> Personal',
].join('\n')
const fencedChart = ['```mermaid', chart, '```'].join('\n')
const escapedChart = fencedChart.replace(/[`[\]]/g, '\\$&')
const pastedCharts = [
  ['````', fencedChart, '````'].join('\n'),
  escapedChart,
  escapedChart.replace(/\n/g, '<br>\n'),
  ['```', 'mermaid', chart, '```'].join('\n'),
  ['```Mermaid', chart, '```'].join('\n'),
].join('\n\n')
const sourceWithTable = pastedCharts + '\n\n| Name |\n| --- |\n| Muse |'
const renderPreview = (content: string) =>
  renderToStaticMarkup(createElement(MarkdownDocument, { content, onEditTable: () => undefined }))
const preview = renderPreview(sourceWithTable)
assert.equal(preview.match(/class="mermaid-block /g)?.length, 5)
assert.equal(preview.match(/data-mermaid-state="loading"/g)?.length, 5)
assert.ok(preview.includes(`data-edit-gfm-table="${sourceWithTable.indexOf('| Name |')}"`))
for (const example of [
  ['````markdown', fencedChart, '````'].join('\n'),
  ['````', 'Example:', fencedChart, '````'].join('\n'),
  ['```text', escapedChart, '```'].join('\n'),
  '```\nmermaid\n```',
  '`mermaid`',
]) {
  assert.doesNotMatch(renderPreview(example), /data-mermaid-state=/)
}

const drawingContent = [
  '![画图][mdp-drawing-test]',
  '',
  '[mdp-drawing-test]: data:image/png;base64,AAAA',
].join('\n')
const drawingHtml = renderToStaticMarkup(
  createElement(
    I18nextProvider,
    { i18n: i18next },
    createElement(MarkdownDocument, {
      content: drawingContent,
      onEditDrawing: () => undefined,
    })
  )
)
assert.match(drawingHtml, /data-drawing-label="mdp-drawing-test"/, 'drawing reference labels survive sanitisation')
assert.match(drawingHtml, /data-drawing-edit="mdp-drawing-test"/, 'a drawing image gets a click-to-edit control in preview')
assert.match(drawingHtml, /aria-label="Edit drawing: 画图"/, 'the edit control has an accessible name')
const pdfHtml = renderToStaticMarkup(
  createElement(
    I18nextProvider,
    { i18n: i18next },
    createElement(MarkdownDocument, {
      content: drawingContent,
      mode: 'pdf',
      onEditDrawing: () => undefined,
    })
  )
)
assert.doesNotMatch(pdfHtml, /data-drawing-edit=/, 'PDF output does not contain an edit button')

const gluedLeadContent = [
  '兼容这种表格 | 异常 | 真正丢的东西 | 通常靠哪些机制接住 |',
  '| --- | --- | --- |',
  '| 搜索过程中服务器重启 | 已完成的搜索结果 | 任务表、断点恢复、执行日志 |',
].join('\n')
const gluedLeadHtml = renderToStaticMarkup(
  createElement(
    I18nextProvider,
    { i18n: i18next },
    createElement(MarkdownDocument, {
      content: gluedLeadContent,
      onEditTable: () => undefined,
    })
  )
)
assert.match(gluedLeadHtml, /<p[^>]*>兼容这种表格<\/p>/, 'header lead-in becomes its own paragraph')
assert.match(gluedLeadHtml, /<table[^>]*>/, 'the glued GFM table still renders as a table')
assert.match(gluedLeadHtml, /搜索过程中服务器重启/)
assert.match(gluedLeadHtml, /任务表、断点恢复、执行日志/)
assert.match(
  gluedLeadHtml,
  new RegExp(`data-edit-gfm-table="${gluedLeadContent.indexOf('| 异常')}"`),
  'preview table edit action uses the original source offset'
)

const startedListContent = ['5. Five', '6. Six', '7. Seven'].join('\n')
const startedListHtml = renderToStaticMarkup(
  createElement(
    I18nextProvider,
    { i18n: i18next },
    createElement(MarkdownDocument, { content: startedListContent })
  )
)
assert.match(
  startedListHtml,
  /<ol start="5" class="list-decimal/,
  'an ordered list keeps its explicit starting number'
)
assert.match(startedListHtml, /<li[^>]*>Five<\/li>/, 'the list content is unchanged')

console.log('MarkdownDocument tests passed')
