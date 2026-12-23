import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9300)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-slides-scroll-'))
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
      await sleep(50)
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
  const readState = () =>
    evaluate(`(() => {
      const root = document.querySelector('[data-testid="slides-view"]')
      const element = root?.querySelector('.slides-document')
      if (!root || !element) return null
      const match = root.innerText.match(/第 (\\d+) \\/ (\\d+) 页/)
      const next = root.querySelector('button[aria-label="${zh.slides.next}"]')
      const prev = root.querySelector('button[aria-label="${zh.slides.previous}"]')
      return {
        page: match ? Number(match[1]) : 0,
        total: match ? Number(match[2]) : 0,
        top: element.scrollTop,
        max: Math.max(0, element.scrollHeight - element.clientHeight),
        viewport: element.clientHeight,
        nextEnabled: Boolean(next && !next.disabled),
        prevEnabled: Boolean(prev && !prev.disabled),
        text: element.innerText,
      }
    })()`)
  const press = (key, shiftKey = false) =>
    evaluate(`(() => {
      const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body
      target.dispatchEvent(new KeyboardEvent('keydown', {
        key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, shiftKey: ${shiftKey}
      }))
      return true
    })()`)
  const clickSlideButton = (label) =>
    evaluate(`document.querySelector('[data-testid="slides-view"] button[aria-label="${label}"]').click()`)
  const waitPage = (page) => waitFor(async () => (await readState())?.page === page, 'slide ' + page)
  const setScrollTop = async (value) => {
    await evaluate(`(() => { document.querySelector('.slides-document').scrollTop = ${value} })()`)
    await sleep(40)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (error) {}",
  })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor mounted')
  await waitFor(async () => (await getDoc()).length > 0, 'initial document loaded')

  const longParagraph = '这是一段用于测试滚动交互的很长内容。'.repeat(90)
  await setDoc(
    [
      '# 长页',
      '',
      longParagraph,
      '',
      '<!-- slide -->',
      '',
      '# 中页',
      '',
      '短内容。',
      '',
      '<!-- slide -->',
      '',
      '# 末页',
      '',
      longParagraph,
    ].join('\n')
  )
  await clickViewButton(zh.slides.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="slides-view"]'))`), 'slides view opens')
  await waitPage(1)

  let state = await readState()
  assert(state.max > 100, 'the first slide has a vertical scrollbar')
  assert(state.top === 0, 'a new slide starts at scroll top')
  assert(state.prevEnabled === false, 'previous is disabled at the start of the first slide')
  assert(state.nextEnabled === true, 'next is enabled on the scrollable first slide')
  await press('ArrowUp')
  await sleep(40)
  state = await readState()
  assert(state.page === 1 && state.top === 0, 'ArrowUp at the top of the first slide does not jump to its bottom')

  console.log('\n[1] Next/previous keys scroll the current slide before turning the page')
  await press('ArrowDown')
  await sleep(40)
  state = await readState()
  assert(state.page === 1 && state.top > 0, 'ArrowDown scrolls instead of leaving the scrollable slide')
  assert(state.prevEnabled === true, 'scrolling down makes previous (scroll up) available')

  await setScrollTop(0)
  let before = 0
  await press('ArrowRight')
  await sleep(40)
  state = await readState()
  assert(state.page === 1 && state.top > before, 'ArrowRight follows the same scroll-first rule')

  await setScrollTop(0)
  before = 0
  await press('PageDown')
  await sleep(40)
  state = await readState()
  assert(state.page === 1 && state.top > before, 'PageDown scrolls a larger step, still on slide 1')

  before = state.top
  await press('ArrowLeft')
  await sleep(40)
  state = await readState()
  assert(state.page === 1 && state.top < before, 'ArrowLeft scrolls back up before going to the previous slide')

  for (let index = 0; index < 100; index += 1) {
    state = await readState()
    if (state.top >= state.max - 0.5) break
    await press('PageDown')
    await sleep(10)
  }
  state = await readState()
  assert(state.page === 1 && state.top >= state.max - 0.5, 'repeated PageDown reaches the bottom without leaving the slide')
  await press('PageDown')
  await waitPage(2)
  state = await readState()
  assert(state.page === 2 && state.top === 0, 'the next PageDown at the bottom turns to slide 2 at its top')

  await press('ArrowDown')
  await waitPage(3)
  assert(true, 'a short slide without a scrollbar still turns immediately with ArrowDown')
  await press('ArrowUp')
  await waitPage(2)
  assert(true, 'ArrowUp at the top of a scrollable slide turns immediately to the previous slide')

  await press('ArrowUp')
  await waitPage(1)
  state = await readState()
  assert(state.top >= state.max - 0.5, 'turning backward into a scrollable slide starts at its bottom')
  before = state.top
  await press('ArrowUp')
  await sleep(40)
  state = await readState()
  assert(state.page === 1 && state.top < before, 'the next ArrowUp scrolls the current slide instead of leaving it')

  console.log('\n[2] Next/previous buttons use the same scroll-first rule')
  await press('Home')
  await waitPage(1)
  await sleep(40)
  state = await readState()
  assert(state.top === 0 && state.prevEnabled === false, 'Home returns to the top of slide 1')
  await clickSlideButton(zh.slides.next)
  await sleep(40)
  state = await readState()
  assert(state.page === 1 && state.top > 0, 'the next button scrolls a scrollable slide first')
  assert(state.prevEnabled === true, 'the previous button becomes enabled after scrolling down')
  assert(
    (await evaluate(`document.activeElement?.getAttribute('role')`)) === 'dialog',
    'clicking a navigation button returns keyboard focus to the slide dialog'
  )
  const afterButtonTop = state.top
  await press(' ', true)
  await sleep(40)
  state = await readState()
  assert(state.page === 1 && state.top < afterButtonTop, 'Shift+Space scrolls backward after a button click')
  await setScrollTop(state.max)
  await sleep(80)
  await clickSlideButton(zh.slides.next)
  await waitPage(2)
  await clickSlideButton(zh.slides.previous)
  await waitPage(1)
  state = await readState()
  assert(state.top >= state.max - 0.5, 'the previous button lands at the bottom of a scrollable slide')
  await clickSlideButton(zh.slides.previous)
  await sleep(40)
  state = await readState()
  assert(state.page === 1 && state.top < state.max, 'the previous button scrolls up before leaving the slide')

  console.log('\n[3] Wheel/trackpad uses the same boundary rule')
  await press('Home')
  await waitPage(1)
  await sleep(200)
  const point = await evaluate(`(() => {
    const rect = document.querySelector('.slides-document').getBoundingClientRect()
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })()`)
  const wheel = async (deltaY) => {
    await send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: point.x,
      y: point.y,
      deltaX: 0,
      deltaY,
    })
    await sleep(100)
  }
  await wheel(180)
  state = await readState()
  assert(state.page === 1 && state.top > 0, 'wheel scrolls a scrollable slide instead of changing page')

  await setScrollTop(state.max)
  await sleep(220)
  await wheel(120)
  await waitPage(2)
  assert(true, 'wheel at the bottom turns to the next slide')
  await sleep(220)
  await wheel(120)
  await waitPage(3)
  assert(true, 'wheel turns a short slide to the next one')
  await setScrollTop((await readState()).max)
  await press('ArrowDown')
  await sleep(40)
  state = await readState()
  assert(state.page === 3 && state.top >= state.max - 0.5, 'next at the end of the final slide neither turns nor resets it')

  await setScrollTop(0)
  await sleep(220)
  await wheel(-120)
  await waitPage(2)
  assert(true, 'wheel up on a short slide turns to the previous slide')
  await sleep(220)
  await wheel(-120)
  await waitPage(1)
  state = await readState()
  assert(state.top >= state.max - 0.5, 'wheel up enters the previous slide at its bottom')
  await sleep(220)
  await wheel(-120)
  state = await readState()
  assert(state.page === 1 && state.top < state.max, 'further wheel up scrolls inside the current slide')

  console.log('\n[4] A Mermaid diagram plus text keeps its SVG mounted while scrolling')
  await clickSlideButton(zh.slides.exit)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after leaving slides')
  const mermaid = [
    '```mermaid',
    'flowchart TD',
    ...Array.from({ length: 14 }, (_, index) => `  N${index}[步骤 ${index}] --> N${index + 1}[步骤 ${index + 1}]`),
    '```',
  ].join('\n')
  await setDoc(
    [
      '# 标题',
      '',
      '这是一段用于测试流程图画面的文字。'.repeat(10),
      '',
      mermaid,
      '',
      '<!-- slide -->',
      '',
      '# 第二页',
      '',
      '结束。',
    ].join('\n')
  )
  await clickViewButton(zh.slides.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="slides-view"]'))`), 'slides view reopens')
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('[data-testid="slides-view"] [data-mermaid-state="loaded"] svg'))`),
    'mermaid diagram loaded',
    30000
  )
  await waitFor(async () => (await readState()).max > 100, 'the Mermaid plus text slide overflows')
  await sleep(100)
  await evaluate(`(() => {
    const root = document.querySelector('[data-testid="slides-view"]')
    const current = () => root.querySelector('[data-mermaid-state]')?.getAttribute('data-mermaid-state') || 'none'
    window.__mermaidStates = [current()]
    new MutationObserver(() => {
      const value = current()
      if (window.__mermaidStates[window.__mermaidStates.length - 1] !== value) window.__mermaidStates.push(value)
    }).observe(root, { subtree: true, attributes: true })
  })()`)
  await setScrollTop(80)
  await sleep(700)
  const mermaidStates = await evaluate(`window.__mermaidStates`)
  console.log('  mermaid state transitions:', JSON.stringify(mermaidStates))
  assert(
    JSON.stringify(mermaidStates) === JSON.stringify(['loaded']),
    'scrolling after the diagram loads does not remount or reload Mermaid'
  )
  state = await readState()
  assert(state.page === 1 && state.top === 80, 'the scroll position survives the state update')
  assert(
    await evaluate(`Boolean(document.querySelector('[data-testid="slides-view"] [data-mermaid-state="loaded"] svg'))`),
    'the loaded diagram SVG is still present after scrolling'
  )

  console.log('\nproblems captured:', problems.length)
  problems.forEach((problem) => console.log(problem))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL SLIDES SCROLL CHECKS PASSED')
} finally {
  try {
    ws?.close()
  } catch {}
  chrome.kill('SIGTERM')
  await sleep(200)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
