import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9282)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-rich-paste-'))
const chrome = spawn(process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,1000', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore'] })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
const problems = []

try {
  for (let i = 0; i < 120; i += 1) { try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break } catch {} await sleep(100) }
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej) })
  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id)
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result)
    } else if (m.method === 'Runtime.exceptionThrown') {
      problems.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 400))
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300))
    }
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails))
    return r.result.value
  }
  const waitFor = async (check, message, timeout = 15000) => {
    const start = Date.now()
    while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(80) }
    throw new Error('TIMEOUT: ' + message)
  }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }
  const getDoc = () => evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  const setDoc = async (text) => {
    await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: 0 } }); })()`)
    await waitFor(async () => (await getDoc()) === text, 'set document content')
  }
  const dispatchPaste = async (html, plain) => {
    return evaluate(`(() => {
      const content = document.querySelector('.cm-content')
      const dt = new DataTransfer()
      dt.setData('text/html', ${JSON.stringify(html)})
      dt.setData('text/plain', ${JSON.stringify(plain)})
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt })
      content.dispatchEvent(event)
      return event.defaultPrevented
    })()`)
  }
  const pasteAndWait = async (html, plain, predicate, message) => {
    const prevented = await dispatchPaste(html, plain)
    await waitFor(async () => predicate(await getDoc()), message)
    return prevented
  }
  const resourceNames = () => evaluate(`performance.getEntriesByType('resource').map((r) => r.name)`)

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (e) {}" })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor mounted')
  await waitFor(async () => (await getDoc()).length > 0, 'initial document loaded')

  console.log('\n[1] rich HTML becomes real Markdown (not plain text)')
  assert(!(await resourceNames()).some((u) => u.includes('clipboardHtmlToMarkdown')), 'the converter chunk is not loaded on the initial page')
  const richHtml = '<h2>Heading</h2><p>Hello <strong>bold</strong> and <em>italic</em> and <del>strike</del> and <a href="https://example.com">link</a>.</p><ul><li>one</li><li>two<ul><li>nested</li></ul></li></ul><blockquote><p>quote</p></blockquote><pre><code class="language-js">const x = 1 &lt; 2;</code></pre><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table><p><code>inline</code> and <u>under</u> and <s>s</s></p>'
  await setDoc('')
  const prevented = await pasteAndWait(richHtml, 'PLAIN FALLBACK SHOULD NOT WIN', (doc) => doc.includes('## Heading'), 'rich paste applied')
  assert(prevented, 'the rich paste handles the clipboard instead of the plain-text path')
  let doc = await getDoc()
  assert(doc.includes('## Heading'), 'heading -> ATX heading')
  assert(doc.includes('Hello **bold** and *italic* and ~strike~ and [link](https://example.com).'), 'bold, italic, strike and link preserved')
  assert(/^ {0,3}- +one$/m.test(doc) && /^ {0,3}- +two$/m.test(doc), 'unordered list items preserved')
  assert(/^ {4}- +nested$/m.test(doc), 'nested list indentation preserved')
  assert(doc.includes('> quote'), 'blockquote preserved')
  assert(doc.includes('```js\nconst x = 1 < 2;\n```'), 'code block and language preserved')
  assert(doc.includes('| A | B |') && doc.includes('| 1 | 2 |'), 'GFM table preserved')
  assert(doc.includes('`inline`') && doc.includes('<u>under</u>') && /~+s~+/.test(doc), 'inline code, underline and strike preserved')
  assert(!doc.includes('PLAIN FALLBACK SHOULD NOT WIN'), 'the plain-text fallback did not replace the rich result')
  assert((await resourceNames()).some((u) => u.includes('clipboardHtmlToMarkdown')), 'the converter chunk loads on demand for the first rich paste')

  console.log('\n[2] Google Docs-style CSS emphasis and normal-weight wrapper')
  await setDoc('')
  const googleDocs = '<b style="font-weight:normal;" id="docs-internal-guid-x"><p><span style="font-weight:700">Bold</span> and <span style="font-style:italic">italic</span>.</p><p><span style="text-decoration:underline">under</span></p><p><span style="font-weight:700"><span style="font-weight:700">Nested</span> outer</span></p></b>'
  await pasteAndWait(googleDocs, 'plain fallback', (d) => d.includes('*italic*'), 'Google Docs style paste applied')
  doc = await getDoc()
  assert(doc === '**Bold** and *italic*.\n\n<u>under</u>\n\n**Nested outer**', 'inline CSS emphasis -> Markdown (whole-document wrapper and duplicate nested bold removed)')

  console.log('\n[3] Headerless spreadsheet tables become GFM tables')
  await setDoc('')
  const excelTable = '<table><tbody><tr>\n<td>A</td>\n<td>B</td>\n</tr><tr><td>1</td><td>2</td></tr></tbody></table>'
  await pasteAndWait(excelTable, 'A\tB\n1\t2', (d) => d.includes('| A | B |'), 'spreadsheet paste converted')
  doc = await getDoc()
  assert(doc.includes('| A | B |\n| --- | --- |\n| 1 | 2 |'), 'first spreadsheet row becomes the GFM header row')
  assert(!doc.includes('\t') && !doc.includes('<table'), 'no tab-separated plain text or raw HTML table remains')

  console.log('\n[4] Word list paragraphs become Markdown lists')
  await setDoc('')
  const wordList = "<p class=MsoListParagraphCxSpFirst style='margin-left:.5in;mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·<span> </span></span>First<o:p></o:p></p><p style='margin-left:1.0in;mso-list:l0 level2 lfo1'><span style='mso-list:Ignore'>o<span> </span></span>Nested</p>"
  await pasteAndWait(wordList, '· First\n o Nested', (d) => d.includes('- First'), 'Word list paste converted')
  doc = await getDoc()
  assert(doc.trim() === '- First\n  - Nested', 'Word list markers and levels are converted')
  await setDoc('')
  const wordOrdered = "<p style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>1.<span> </span></span>First</p>"
  await pasteAndWait(wordOrdered, '1. First', (d) => d.includes('1. First'), 'Word ordered list paste converted')
  assert((await getDoc()).includes('1. First'), 'Word numbered marker is retained as an ordered list')

  console.log('\n[5] dangerous pasted HTML is removed')
  await setDoc('')
  await evaluate(`window.__mdpRichPasteXss = undefined`)
  const dangerous = '<p onclick="window.__mdpRichPasteXss=1">Click <a href="javascript:window.__mdpRichPasteXss=2">bad</a></p><script>window.__mdpRichPasteXss=3</script><img src="x" onerror="window.__mdpRichPasteXss=4">'
  await pasteAndWait(dangerous, 'Click bad', (d) => d.includes('Click'), 'dangerous HTML paste handled')
  doc = await getDoc()
  assert((await evaluate(`window.__mdpRichPasteXss`)) === undefined, 'script/event-handler payloads did not execute')
  assert(!doc.includes('javascript:') && !doc.includes('<script') && !doc.includes('onerror'), 'unsafe tags, handlers and javascript: links are absent from Markdown')

  console.log('\n[6] rich paste replaces the current selection')
  await setDoc('alpha beta')
  await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ selection: { anchor: 0, head: 5 } }); })()`)
  await pasteAndWait('<strong>first</strong>', 'first', (d) => d === '**first** beta', 'selection paste applied')
  assert((await getDoc()) === '**first** beta', 'pasted Markdown replaces exactly the selected range')

  console.log('\n[7] plain text / plain Markdown remains untouched')
  await setDoc('')
  const htmlWrappedPlain = '<meta charset="utf-8"><span>plain **markdown**\nnext line</span>'
  await dispatchPaste(htmlWrappedPlain, 'plain **markdown**\nnext line')
  await waitFor(async () => (await getDoc()) === 'plain **markdown**\nnext line', 'plain paste applied')
  assert((await getDoc()) === 'plain **markdown**\nnext line', 'HTML without rich structure stays on the plain-text path')

  console.log('\n[8] screenshot / copy-image still embeds instead of becoming a link')
  await setDoc('')
  const imagePasteResult = await evaluate(`(() => {
    const content = document.querySelector('.cm-content')
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9HX0sAAAAASUVORK5CYII='), (c) => c.charCodeAt(0))
    const file = new File([bytes], 'pixel.png', { type: 'image/png' })
    const dt = new DataTransfer()
    dt.items.add(file)
    dt.setData('text/html', '<img src="https://example.com/pixel.png">')
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt })
    content.dispatchEvent(event)
    return { prevented: event.defaultPrevented, files: dt.files.length }
  })()`)
  assert(imagePasteResult.prevented && imagePasteResult.files === 1, 'image-only clipboard is handled by the image path')
  await waitFor(async () => /mdp-paste-/.test(await getDoc()), 'pasted image reference inserted')
  doc = await getDoc()
  assert(/!\[pixel\]\[mdp-paste-[^\]]+\]/.test(doc), 'image-only clipboard is embedded as a reference, not a remote Markdown link')
  assert(/\[mdp-paste-[^\]]+\]: data:image\/png;base64,/.test(doc), 'the pasted image has a data-URL definition')

  console.log('\n[9] Mermaid source survives rich paste and renders alongside inline HTML')
  const chart = [
    '```mermaid',
    'flowchart TB',
    '    User["用户"]',
    '',
    '    Personal["Personal Intelligence<br/>个人助理与长期关系 · Muse"]',
    '    User --> Personal',
    '```',
  ].join('\n')
  await setDoc('')
  const chartHtml = '<pre><code>' + chart.replaceAll('<', '&lt;') + '</code></pre>'
  await pasteAndWait(chartHtml, chart, (text) => text === chart, 'Mermaid source pasted verbatim')
  const wrapped = ['````', chart, '````'].join('\n')
  const escaped = chart.replace(/[`[\]]/g, '\\$&')
  await setDoc([await getDoc(), wrapped, escaped, '<u>under</u><br>next'].join('\n\n'))
  await evaluate(`Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === ${JSON.stringify(zh.editor.preview)}).click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.markdown-document--preview'))`), 'preview rendered')
  assert(await evaluate(`document.querySelector('.markdown-document--preview u')?.textContent === 'under'`), 'underline HTML is allowed and rendered')
  assert(await evaluate(`Boolean(document.querySelector('.markdown-document--preview br'))`), 'line breaks are rendered')
  await waitFor(() => evaluate(`document.querySelectorAll('.markdown-document--preview [data-mermaid-state="loaded"] svg').length === 3`), 'all Mermaid diagrams rendered')
  assert(await evaluate(`Array.from(document.querySelectorAll('.markdown-document--preview .mermaid-diagram svg')).every(svg =>
    svg.getBoundingClientRect().height > 0 && svg.querySelectorAll('g.node').length === 2 &&
    svg.textContent.includes('个人助理与长期关系 · Muse'))`), 'all three diagrams have two visible nodes and the Chinese label')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL RICH PASTE CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(200)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
