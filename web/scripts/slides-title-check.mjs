import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9298)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-slides-title-'))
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
      const canvas = root.querySelector('.slides-canvas')
      const doc = canvas?.querySelector('.markdown-document')
      if (!canvas || !doc) return null
      const h1 = doc.querySelector('h1')
      const h1Rect = h1?.getBoundingClientRect()
      const canvasRect = canvas.getBoundingClientRect()
      return {
        layout: canvas.getAttribute('data-slide-layout'),
        headingCount: doc.querySelectorAll('h1').length,
        headingTags: Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6')).map(
          (heading) => heading.tagName + ':' + heading.textContent.trim()
        ),
        heading: h1?.textContent?.trim() ?? null,
        fontSize: h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0,
        textAlign: h1 ? getComputedStyle(h1).textAlign : null,
        content: doc.innerText.trim(),
        paragraphCount: doc.querySelectorAll('p').length,
        offsetX: h1Rect
          ? Math.abs((h1Rect.left + h1Rect.right) / 2 - (canvasRect.left + canvasRect.right) / 2)
          : 999,
        bottomRatio: h1Rect
          ? (h1Rect.bottom - canvasRect.top) / canvasRect.height
          : 999,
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
    '# 封面标题',
    '',
    '这是标题后的正文，不应出现在封面页。',
    '',
    '## 第二节',
    '',
    '第二节正文。',
  ].join('\n')
  console.log('\n[1] An H1 is rendered as a standalone landscape cover page')
  await setDoc(slideContent)
  await clickViewButton(zh.slides.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="slides-view"]'))`), 'slides view opens')
  await waitFor(async () => (await readCurrentSlide())?.heading === '封面标题', 'cover slide renders')
  let slide = await readCurrentSlide()
  assert(slide.layout === 'cover', 'the H1 slide uses the cover layout')
  assert(slide.content === '封面标题', 'the H1 is alone on its page; its body is not mixed into the cover')
  assert(
    JSON.stringify(slide.headingTags) === JSON.stringify(['H1:封面标题']),
    'the cover contains exactly one H1 and no other heading'
  )
  assert(slide.paragraphCount === 0, 'no body paragraph is rendered on the cover')
  assert(['start', 'left'].includes(slide.textAlign), 'the cover heading aligns to the start of the page')
  assert(slide.fontSize > 48, 'the cover heading uses a larger font than the previous 3rem H1')
  assert(slide.offsetX <= 4, 'the heading is centred in the slide canvas')
  assert(slide.bottomRatio > 0 && slide.bottomRatio < .5, 'the title fits above the mountain ridgeline')
  assert(slide.text.includes('第 1 / 3 页'), 'the H1 cover is its own generated page')

  console.log('\n[2] The prose after the H1 is preserved on following slides')
  await evaluate(
    `document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.next}"]').click()`
  )
  await waitFor(
    async () => (await readCurrentSlide())?.content.includes('这是标题后的正文'),
    'cover body renders on the next slide'
  )
  slide = await readCurrentSlide()
  assert(slide.layout === 'content', 'the following body slide is not styled as a cover')
  assert(slide.headingCount === 0, 'the H1 is not repeated after the cover')
  assert(slide.text.includes('第 2 / 3 页'), 'the preserved body becomes the next slide')

  await evaluate(
    `document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.next}"]').click()`
  )
  await waitFor(async () => (await readCurrentSlide())?.content.includes('第二节正文'), 'second section renders')
  slide = await readCurrentSlide()
  assert(slide.layout === 'content', 'a later H2 slide remains a normal content slide')
  assert(slide.headingTags.includes('H2:第二节'), 'the next section remains an H2, not a cover')
  assert(slide.headingCount === 0, 'the next section is not a second H1 cover')
  assert(slide.text.includes('第 3 / 3 页'), 'the original following section remains available')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((problem) => console.log(problem))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL SLIDES TITLE CHECKS PASSED')
} finally {
  try {
    ws?.close()
  } catch {}
  chrome.kill('SIGTERM')
  await sleep(200)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
