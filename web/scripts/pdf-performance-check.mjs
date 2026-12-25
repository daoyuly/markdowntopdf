import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9312)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-pdf-performance-'))
const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-pdf-performance-download-'))
const chrome = spawn(
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-crash-reporter',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1440,1000',
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'ignore'] }
)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let ws
const problems = []

try {
  for (let index = 0; index < 120; index += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break
    } catch {}
    await sleep(100)
  }
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then(
    (response) => response.json()
  )
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve)
    ws.addEventListener('error', reject)
  })

  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) request.reject(new Error(JSON.stringify(message.error)))
      else request.resolve(message.result)
    } else if (message.method === 'Runtime.exceptionThrown') {
      problems.push('exception: ' + JSON.stringify(message.params.exceptionDetails).slice(0, 500))
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      problems.push(
        'console.error: ' +
          message.params.args
            .map((arg) => arg.value ?? arg.description)
            .join(' ')
            .slice(0, 400)
      )
    }
  })

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const waitFor = async (check, message, timeout = 30000) => {
    const start = Date.now()
    while (Date.now() - start < timeout) {
      try {
        if (await check()) return
      } catch {}
      await sleep(80)
    }
    throw new Error('TIMEOUT: ' + message)
  }
  const assert = (condition, message) => {
    if (!condition) throw new Error('ASSERT FAILED: ' + message)
    console.log('  PASS  ' + message)
  }
  const waitForLoad = () =>
    new Promise((resolve) => {
      const handler = (event) => {
        const message = JSON.parse(event.data)
        if (message.method !== 'Page.loadEventFired') return
        ws.removeEventListener('message', handler)
        resolve()
      }
      ws.addEventListener('message', handler)
    })
  const reload = async () => {
    const loaded = waitForLoad()
    await send('Page.reload')
    await loaded
    await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor ready after reload')
    await waitFor(async () => (await getDoc()).length > 0, 'document loaded after reload')
  }
  const getDoc = () =>
    evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  const setDoc = async (text) => {
    await evaluate(`(() => {
      const view = document.querySelector('.cm-content').cmView.view
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} },
        selection: { anchor: 0 },
      })
    })()`)
    await waitFor(async () => (await getDoc()) === text, 'document content set')
  }
  const clickDownload = () =>
    evaluate(`(() => {
      const button = Array.from(document.querySelectorAll('button')).find((candidate) =>
        candidate.getAttribute('aria-label') === ${JSON.stringify(zh.editor.downloadPdf)} && !candidate.disabled
      )
      if (!button) return false
      button.click()
      return true
    })()`)
  const waitForPdf = async () => {
    const start = Date.now()
    while (Date.now() - start < 120000) {
      const files = fs.readdirSync(downloadDir).filter((name) => name.endsWith('.pdf'))
      if (files.length) {
        const file = path.join(downloadDir, files[0])
        const firstSize = fs.statSync(file).size
        await sleep(200)
        const secondSize = fs.statSync(file).size
        if (firstSize > 1000 && firstSize === secondSize) return { ms: Date.now() - start, file, size: secondSize }
      }
      await sleep(80)
    }
    throw new Error('TIMEOUT: PDF download')
  }
  const clearDownloads = () => {
    for (const name of fs.readdirSync(downloadDir)) fs.rmSync(path.join(downloadDir, name), { recursive: true, force: true })
  }
  const fontRequests = () =>
    evaluate(`performance.getEntriesByType('resource').map((entry) => {
      try { return new URL(entry.name).pathname } catch { return '' }
    }).filter((path) => path.startsWith('/fonts/'))`)
  const exportPdf = async (label) => {
    await sleep(300)
    clearDownloads()
    await evaluate(`performance.clearResourceTimings()`)
    const start = Date.now()
    if (!(await clickDownload())) throw new Error('download button not found')
    const result = await waitForPdf()
    await waitFor(
      () => evaluate(`!Array.from(document.querySelectorAll('button')).find((button) => button.getAttribute('aria-label') === ${JSON.stringify(zh.editor.downloadPdf)})?.disabled`),
      'download button enabled after export'
    )
    const fonts = await fontRequests()
    console.log(`  ${label}: ${Date.now() - start} ms, ${result.size} bytes`)
    return { ...result, fonts }
  }
  const hasFont = (fonts, name) => fonts.some((font) => font.endsWith('/' + name))
  const katexFonts = (fonts) => fonts.filter((font) => font.includes('/fonts/katex/'))

  await send('Page.enable')
  await send('Runtime.enable')
  try {
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir })
  } catch {
    await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir })
  }
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (error) {}",
  })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor ready')
  await waitFor(async () => (await getDoc()).length > 0, 'default document loaded')

  console.log('\n[1] Sample with code and math uses the compact CJK font and only used KaTeX faces')
  // The built-in sample no longer includes code or math by default.
  await setDoc((await getDoc()) + '\n\n`code` and $x^2$')
  const defaultExport = await exportPdf('default export')
  assert(hasFont(defaultExport.fonts, 'SourceHanSansSC-Regular-Common.ttf'), 'built-in sample uses the Common Source Han font')
  assert(hasFont(defaultExport.fonts, 'NotoSansSC-Bold-Common.ttf'), 'built-in sample uses the Common bold font')
  assert(!hasFont(defaultExport.fonts, 'SourceHanSansSC-Regular.ttf'), 'built-in sample does not trigger the full 4.7 MB CJK font')
  assert(!hasFont(defaultExport.fonts, 'NotoSansSC-Bold.ttf'), 'built-in sample does not trigger the full 10.6 MB bold font')
  assert(katexFonts(defaultExport.fonts).length > 0 && katexFonts(defaultExport.fonts).length <= 5, 'only the used KaTeX faces are loaded (not all 20)')
  assert(hasFont(defaultExport.fonts, 'JetBrainsMono-Regular.ttf'), 'code text loads the monospace font')

  await reload()
  const mathContent = Array.from({ length: 10 }, (_, index) => `## 公式 ${index + 1}\n\n$$x_{${index + 1}}^2 + y_{${index + 1}}^2 = z_{${index + 1}}^2$$`).join('\n\n')
  await setDoc(`# 数学测试\n\n${mathContent}`)
  console.log('\n[2] A formula-only document loads only its two KaTeX faces')
  const mathExport = await exportPdf('math export')
  assert(hasFont(mathExport.fonts, 'KaTeX_Main-Regular.ttf'), 'KaTeX Main regular is loaded')
  assert(hasFont(mathExport.fonts, 'KaTeX_Math-Italic.ttf'), 'KaTeX Math italic is loaded')
  assert(katexFonts(mathExport.fonts).length < 8, 'unused KaTeX fonts are skipped')
  assert(!hasFont(mathExport.fonts, 'JetBrainsMono-Regular.ttf'), 'a document without code skips monospace fonts')

  await reload()
  await setDoc(['# 普通文本', '', '只使用中文与 English.'].join('\n'))
  console.log('\n[3] Plain text skips both monospace and KaTeX fonts')
  const plainExport = await exportPdf('plain export')
  assert(katexFonts(plainExport.fonts).length === 0, 'plain text loads no KaTeX fonts')
  assert(!hasFont(plainExport.fonts, 'JetBrainsMono-Regular.ttf'), 'plain text loads no monospace fonts')
  assert(hasFont(plainExport.fonts, 'SourceHanSansSC-Regular-Common.ttf'), 'plain text still uses the Common CJK font')

  await reload()
  await setDoc('# 生僻字测试\n\n龘靐 罕见汉字。\n')
  console.log('\n[4] Rare characters still use full-coverage fonts')
  const rareExport = await exportPdf('rare export')
  assert(hasFont(rareExport.fonts, 'SourceHanSansSC-Regular.ttf'), 'rare characters request the full regular CJK font')
  assert(hasFont(rareExport.fonts, 'NotoSansSC-Bold.ttf'), 'rare characters request the full bold CJK font')

  console.log('\n[5] Headings stay with the first rows of tables across page breaks')
  for (const [rowCount, paragraphs] of [[3, 0], [26, 0], [60, 0], [9, 25]]) {
    const ids = Array.from({ length: rowCount }, (_, i) => 'ID' + (101 + i))
    const table = ids.map(id => `| ${id} | 测试内容 |`).join('\n')
    await setDoc('测试段落。\n\n'.repeat(paragraphs) + '# 项目明细\n\n| 编号 | 说明 |\n| --- | --- |\n' + table + '\n\n## 结束')
    const { file } = await exportPdf(`${rowCount} rows after ${paragraphs} paragraphs`)
    const text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' })
    const pages = text.replace(/\f$/, '').split('\f')
    const headingPage = pages.findIndex(page => page.includes('项目明细'))
    assert(paragraphs ? headingPage >= 0 : headingPage === 0, 'heading appears at the expected position')
    assert(/项目明细[\s\S]*编号[\s\S]*ID101/.test(pages[headingPage]), 'heading, header and first data row share a page')
    assert(pages.every(page => /测试段落|ID\d+|结束/.test(page)), 'no blank or footer-only pages')
    assert(text.match(/ID\d+/g)?.join() === ids.join(), 'every row appears exactly once and in order')
    if (rowCount === 3) assert(pages.length === 1, 'a short table fits under the heading')
    if (rowCount === 26) {
      // Clipped text survives extraction. Render the continuation's first column
      // below the repeated header and check for dark ink, ignoring light borders.
      const crop = execFileSync('pdftoppm', [
        '-f', '2', '-l', '2', '-singlefile', '-gray', '-r', '72',
        '-x', '38', '-y', '60', '-W', '130', '-H', '60', file,
      ])
      const pixels = crop.subarray(-130 * 60)
      assert(pixels.filter(value => value < 125).length > 20, 'continuation rows are visibly rendered on page 2')
    }
  }

  console.log('\n[6] Mermaid diagrams stay intact with their headings near a page break')
  for (const [count, intro] of [[10, ''], [15, ''], [11, '工作流程。']]) {
    const labels = Array.from({ length: count }, (_, i) => `Node${101 + i}`)
    const chart = labels.map((label, i) => `N${i}[${label}]`).join(' --> ')
    await setDoc([
      '测试段落。\n\n'.repeat(20).trim(), '## 自主工作推进系统', intro,
      '```mermaid\nflowchart TD\n' + chart + '\n```', '## 下一节', '完成。',
    ].filter(Boolean).join('\n\n'))
    const { file } = await exportPdf(`${count} Mermaid nodes`)
    const text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' })
    const pages = text.replace(/\f$/, '').split('\f')
    const headingPage = pages.find(page => page.includes('自主工作推进系统'))
    assert(headingPage?.includes(intro) && headingPage.match(/Node\d+/g)?.join() === labels.join(),
      'heading, optional introduction and complete diagram share one page')
    assert(pages.every(page => /测试段落|Node101|完成。/.test(page)), 'no blank or footer-only pages')
    assert(text.match(/Node\d+/g)?.join() === labels.join() && text.includes('完成。'),
      'each node appears once in order and the following section is preserved')
  }

  console.log('\nproblems captured:', problems.length)
  problems.forEach((problem) => console.log(problem))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL PDF PERFORMANCE CHECKS PASSED')
} finally {
  try {
    ws?.close()
  } catch {}
  chrome.kill('SIGTERM')
  await sleep(200)
  fs.rmSync(profileDir, { recursive: true, force: true })
  fs.rmSync(downloadDir, { recursive: true, force: true })
}
