import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9299)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-slides-subheadings-'))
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
      const canvas = root?.querySelector('.slides-canvas')
      const doc = canvas?.querySelector('.markdown-document')
      if (!root || !canvas || !doc) return null
      return {
        text: root.innerText,
        content: doc.innerText.trim(),
        headings: Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6')).map(
          (heading) => heading.tagName + ':' + heading.textContent.trim()
        ),
      }
    })()`)
  const nextSlide = async () => {
    await evaluate(
      `document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.next}"]').click()`
    )
    await sleep(100)
  }
  const exitSlides = async () => {
    await evaluate(
      `document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.exit}"]').click()`
    )
    await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after slides exit')
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (error) {}",
  })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor mounted')
  await waitFor(async () => (await getDoc()).length > 0, 'initial document loaded')

  console.log('\n[1] A section with multiple H2s yields one slide per H2 even when H1 is more frequent')
  await setDoc(
    [
      '# 第一章',
      '',
      '## 1.1 第一小节',
      '',
      '第一节正文。',
      '',
      '## 1.2 第二小节',
      '',
      '第二节正文。',
      '',
      '# 第二章',
      '# 第三章',
    ].join('\n')
  )
  await clickViewButton(zh.slides.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="slides-view"]'))`), 'slides view opens')
  let slide = await readCurrentSlide()
  assert(slide.text.includes('第 1 / 5 页'), 'the deck has five slides, not four merged into one')
  assert(JSON.stringify(slide.headings) === JSON.stringify(['H1:第一章']), 'the H1 is the first cover')

  console.log('\n[2] Both H2 headings become their own content slides')
  await nextSlide()
  slide = await readCurrentSlide()
  assert(JSON.stringify(slide.headings) === JSON.stringify(['H2:1.1 第一小节']), 'the first H2 is its own slide')
  assert(slide.content.includes('第一节正文。'), 'the first H2 body is on its slide')
  assert(slide.text.includes('第 2 / 5 页'), 'the first H2 is slide 2 / 5')

  await nextSlide()
  slide = await readCurrentSlide()
  assert(JSON.stringify(slide.headings) === JSON.stringify(['H2:1.2 第二小节']), 'the second H2 is not merged into the first H2 slide')
  assert(slide.content.includes('第二节正文。'), 'the second H2 body is on its slide')
  assert(slide.text.includes('第 3 / 5 页'), 'the second H2 is slide 3 / 5')

  await nextSlide()
  slide = await readCurrentSlide()
  assert(JSON.stringify(slide.headings) === JSON.stringify(['H1:第二章']), 'the following H1 is still its own cover')
  await nextSlide()
  slide = await readCurrentSlide()
  assert(JSON.stringify(slide.headings) === JSON.stringify(['H1:第三章']), 'the last H1 is still its own cover')
  await exitSlides()

  console.log('\n[3] Equal H1 and H2 counts also split at the deeper level')
  await setDoc([
    '# 甲',
    '',
    '## A',
    '',
    'alpha',
    '',
    '## B',
    '',
    'beta',
    '',
    '# 乙',
    '',
    'tail',
  ].join('\n'))
  await clickViewButton(zh.slides.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="slides-view"]'))`), 'slides view reopens')
  slide = await readCurrentSlide()
  assert(slide.text.includes('第 1 / 5 页'), 'the tie between one H1 pair with two H2s also gives five slides')
  await nextSlide()
  slide = await readCurrentSlide()
  assert(JSON.stringify(slide.headings) === JSON.stringify(['H2:A']), 'tie: H2 A gets its own slide')
  await nextSlide()
  slide = await readCurrentSlide()
  assert(JSON.stringify(slide.headings) === JSON.stringify(['H2:B']), 'tie: H2 B gets its own slide')
  await exitSlides()

  console.log('\nproblems captured:', problems.length)
  problems.forEach((problem) => console.log(problem))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL SLIDES SUBHEADING CHECKS PASSED')
} finally {
  try {
    ws?.close()
  } catch {}
  chrome.kill('SIGTERM')
  await sleep(200)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
