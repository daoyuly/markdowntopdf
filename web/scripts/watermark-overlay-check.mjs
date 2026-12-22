import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9297)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-watermark-overlay-'))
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
  const waitFor = async (check, message, timeout = 20000) => {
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
  const getDoc = () => evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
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
  const clickViewButton = async (label) => {
    await evaluate(
      `Array.from(document.querySelectorAll('.editor-view-bar button')).find((button) => button.textContent.includes(${JSON.stringify(label)})).click()`
    )
  }
  const readWatermark = () =>
    evaluate(`(() => {
      const preview = document.querySelector('.markdown-document--preview')
      const scroll = preview?.parentElement?.parentElement
      const overlay = document.querySelector('[data-watermark-overlay]')
      if (!preview || !scroll || !overlay) return null
      const view = scroll.getBoundingClientRect()
      const spans = Array.from(overlay.querySelectorAll('span'))
      const visible = spans.filter((span) => {
        const rect = span.getBoundingClientRect()
        return (
          rect.bottom > view.top &&
          rect.top < view.bottom &&
          rect.right > view.left &&
          rect.left < view.right
        )
      })
      return {
        scrollTop: scroll.scrollTop,
        scrollHeight: scroll.scrollHeight,
        clientHeight: scroll.clientHeight,
        wrapperHeight: preview.parentElement.getBoundingClientRect().height,
        overlayHeight: overlay.getBoundingClientRect().height,
        markerCount: spans.length,
        visibleCount: visible.length,
        maxMarkerTop: spans.length ? Math.max(...spans.map((span) => parseFloat(span.style.top))) : 0,
        markerText: spans[0]?.textContent ?? null,
      }
    })()`)

  await send('Page.enable')
  await send('Runtime.enable')
  const watermarkSettings = JSON.stringify({
    enabled: true,
    text: '机密水印',
    opacity: 0.16,
    fontSize: 28,
    rotate: -30,
    gapX: 180,
    gapY: 140,
    color: '#9ca3af',
    bold: false,
    previewVisible: true,
    autoUser: null,
  })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: [
      'try {',
      "localStorage.setItem('i18nextLng', 'zh');",
      "Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' });",
      `localStorage.setItem('mdp_watermark_settings', ${JSON.stringify(watermarkSettings)});`,
      '} catch (error) {}',
    ].join(' '),
  })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('.cm-content'))`),
    'editor mounted'
  )
  await waitFor(async () => (await getDoc()).length > 0, 'initial document loaded')

  const longContent = Array.from(
    { length: 60 },
    (_, index) =>
      `## 第 ${index + 1} 节\n\n这是第 ${index + 1} 段，用于验证水印在长文档滚动后的覆盖。`
  ).join('\n\n')

  console.log('\n[1] The watermark covers the first preview screen')
  await setDoc(longContent)
  await clickViewButton(zh.editor.preview)
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('.markdown-document--preview'))`),
    'preview renders'
  )
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('[data-watermark-overlay] span'))`),
    'watermark overlay renders'
  )
  await waitFor(async () => {
    const state = await readWatermark()
    return state && state.overlayHeight > 0 && state.maxMarkerTop > state.clientHeight
  }, 'watermark overlay is measured')
  const top = await readWatermark()
  assert(top.markerCount > 20, 'the watermark is tiled across the document')
  assert(top.visibleCount > 0, 'watermark text is visible in the first viewport')
  assert(top.markerText === '机密水印', 'the configured watermark text is rendered')
  assert(top.scrollHeight > top.clientHeight * 2, 'the test document requires several screens')
  assert(
    top.overlayHeight >= top.wrapperHeight - 1,
    'the watermark layer is as tall as the whole preview document, not a fixed rectangle'
  )
  assert(
    top.maxMarkerTop > 1400,
    'tiled watermark anchors continue past the old fixed 1400px overlay'
  )

  console.log('\n[2] The watermark remains visible on a later screen')
  await evaluate(`(() => {
    const preview = document.querySelector('.markdown-document--preview')
    const scroll = preview.parentElement.parentElement
    scroll.scrollTop = scroll.scrollHeight
  })()`)
  await waitFor(async () => (await readWatermark())?.scrollTop > 0, 'preview scrolls down')
  const bottom = await readWatermark()
  assert(bottom.scrollTop > bottom.clientHeight, 'the preview scrolled to a later screen')
  assert(bottom.visibleCount > 0, 'watermark text is still visible after scrolling to the next screen')
  assert(bottom.markerText === '机密水印', 'the continued watermark keeps the configured text')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((problem) => console.log(problem))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL WATERMARK OVERLAY CHECKS PASSED')
} finally {
  try {
    ws?.close()
  } catch {}
  chrome.kill('SIGTERM')
  await sleep(200)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
