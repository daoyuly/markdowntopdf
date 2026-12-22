import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9295)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-slides-list-'))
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
  const readCurrentSlide = () =>
    evaluate(`(() => {
      const root = document.querySelector('[data-testid="slides-view"]')
      if (!root) return null
      const list = root.querySelector('.slides-document ol')
      return {
        listCount: root.querySelectorAll('.slides-document ol').length,
        start: list?.getAttribute('start') ?? null,
        markerStyle: list ? getComputedStyle(list).listStyleType : null,
        items: list ? Array.from(list.children).map((item) => item.textContent.trim()) : [],
        text: root.innerText,
      }
    })()`)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (error) {}",
  })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('.cm-content'))`),
    'editor mounted'
  )
  await waitFor(async () => (await getDoc()).length > 0, 'initial document loaded')

  const slideContent = [
    '# 第一页',
    '',
    '5. 第五项',
    '6. 第六项',
    '7. 第七项',
    '',
    '<!-- slide -->',
    '',
    '# 第二页',
    '',
    '10. 第十项',
    '11. 第十一项',
  ].join('\n')
  console.log('\n[1] A non-one ordered list start is kept in presentation mode')
  await setDoc(slideContent)
  await clickViewButton(zh.slides.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="slides-view"]'))`), 'slides view opens')
  await waitFor(async () => (await readCurrentSlide())?.listCount === 1, 'first slide list renders')
  let slide = await readCurrentSlide()
  assert(slide.markerStyle === 'decimal', 'ordered list markers still use decimal styling')
  assert(slide.start === '5', 'the first list starts at 5 instead of silently resetting to 1')
  assert(
    JSON.stringify(slide.items) === JSON.stringify(['第五项', '第六项', '第七项']),
    'every first-slide list item keeps its text'
  )
  assert(slide.text.includes('第 1 / 2 页'), 'the first slide is the first generated page')

  console.log('\n[2] The next slide keeps its own starting number')
  await evaluate(
    `document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.next}"]').click()`
  )
  await waitFor(async () => (await readCurrentSlide())?.start === '10', 'second slide list renders')
  slide = await readCurrentSlide()
  assert(slide.start === '10', 'the second list starts at 10 and increments from there')
  assert(slide.markerStyle === 'decimal', 'the second list keeps decimal marker styling')
  assert(
    JSON.stringify(slide.items) === JSON.stringify(['第十项', '第十一项']),
    'the second-slide items are intact'
  )

  console.log('\n[3] Preview shares the same explicit list start')
  await evaluate(`document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.exit}"]').click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor returns after slides')
  await clickViewButton(zh.editor.preview)
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('.markdown-document--preview ol'))`),
    'preview list renders'
  )
  const previewStart = await evaluate(
    `document.querySelector('.markdown-document--preview ol')?.getAttribute('start')`
  )
  assert(previewStart === '5', 'preview shares the preserved list start')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((problem) => console.log(problem))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL SLIDES LIST CHECKS PASSED')
} finally {
  try {
    ws?.close()
  } catch {}
  chrome.kill('SIGTERM')
  await sleep(200)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
