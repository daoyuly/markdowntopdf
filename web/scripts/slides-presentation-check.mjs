import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9302)
const screenshotDir = process.env.SLIDES_SCREENSHOT_DIR || ''
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-slides-presentation-'))
const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-slides-download-'))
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
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((response) =>
    response.json()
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
    const { x, y } = await evaluate(`(() => {
      const button = Array.from(document.querySelectorAll('.editor-view-bar button')).find((button) => button.textContent.includes(${JSON.stringify(label)}))
      const rect = button.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })()`)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
    }
  }
  const clickSlideButton = async (label) =>
    evaluate(
      `document.querySelector('[data-testid="slides-view"] button[aria-label="${label}"]').click()`
    )
  const press = async (key, shiftKey = false) => {
    await evaluate(`(() => {
      const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body
      target.dispatchEvent(new KeyboardEvent('keydown', {
        key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, shiftKey: ${JSON.stringify(shiftKey)}
      }))
      return true
    })()`)
    await sleep(50)
  }
  const pressTab = async (shift = false) => {
    const modifiers = shift ? 8 : 0
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers })
    await sleep(30)
  }
  const clearDownloads = () => {
    for (const name of fs.readdirSync(downloadDir)) fs.rmSync(path.join(downloadDir, name), { recursive: true, force: true })
  }
  const waitForPdf = async (timeout = 90000) => {
    const start = Date.now()
    while (Date.now() - start < timeout) {
      const files = fs.readdirSync(downloadDir).filter((name) => name.endsWith('.pdf'))
      if (files.length > 0) {
        const file = path.join(downloadDir, files[0])
        if (fs.statSync(file).size > 1000) return file
      }
      await sleep(250)
    }
    throw new Error('TIMEOUT: slide PDF download')
  }
  const readState = () =>
    evaluate(`(() => {
      const root = document.querySelector('[data-testid="slides-view"]')
      if (!root) return null
      const canvas = root.querySelector('.slides-canvas')
      const frame = root.querySelector('[data-testid="slides-canvas-frame"]')
      const doc = root.querySelector('.slides-document')
      const label = root.querySelector('.sr-only')?.textContent ?? ''
      const match = label.match(/第 (\\d+) \\/ (\\d+) 页/)
      const next = root.querySelector('button[aria-label="${zh.slides.next}"]')
      const prev = root.querySelector('button[aria-label="${zh.slides.previous}"]')
      const exportButton = root.querySelector('button[aria-label="${zh.slides.exportPdf}"]')
      const cr = canvas?.getBoundingClientRect()
      const h1 = canvas?.querySelector('h1')
      const h2 = canvas?.querySelector('h2')
      const body = canvas?.querySelector('p,li') ?? canvas?.querySelector('.markdown-document')
      return {
        page: match ? Number(match[1]) : 0,
        total: match ? Number(match[2]) : 0,
        presenting: root.dataset.presenting === 'true',
        chromeVisible: root.dataset.chromeVisible === 'true',
        hasTopbar: Boolean(root.querySelector('[data-testid="slides-topbar"]')),
        hasFooter: Boolean(root.querySelector('[data-testid="slides-footer"]')),
        overviewOpen: Boolean(root.querySelector('[data-testid="slides-overview"]')),
        preflightOpen: Boolean(root.querySelector('[data-testid="slides-preflight"]')),
        blackout: root.querySelector('[data-testid="slides-blackout"]')?.className ?? null,
        top: doc ? doc.scrollTop : 0,
        max: doc ? Math.max(0, doc.scrollHeight - doc.clientHeight) : 0,
        scrollHeight: doc ? doc.scrollHeight : 0,
        clientHeight: doc ? doc.clientHeight : 0,
        logicalWidth: canvas ? canvas.offsetWidth : 0,
        logicalHeight: canvas ? canvas.offsetHeight : 0,
        renderedWidth: cr ? cr.width : 0,
        renderedHeight: cr ? cr.height : 0,
        scale: frame ? Number(frame.dataset.slideScale) : 0,
        fontH1: h1 ? getComputedStyle(h1).fontSize : null,
        fontH2: h2 ? getComputedStyle(h2).fontSize : null,
        fontBody: body ? getComputedStyle(body).fontSize : null,
        nextDisabled: Boolean(next?.disabled),
        prevDisabled: Boolean(prev?.disabled),
        exportDisabled: Boolean(exportButton?.disabled),
        overflowBadge: root.querySelector('[data-testid="slides-overflow-badge"]')?.getAttribute('data-overflow') ?? 'false',
        label,
      }
    })()`)
  const waitPage = (page) => waitFor(async () => (await readState())?.page === page, 'slide ' + page)
  const screenshot = async (name) => {
    if (!screenshotDir) return
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    fs.mkdirSync(screenshotDir, { recursive: true })
    fs.writeFileSync(path.join(screenshotDir, `${name}.png`), Buffer.from(data, 'base64'))
  }
  const enterSlides = async (label = zh.slides.title) => {
    await clickViewButton(label)
    await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="slides-view"]'))`), 'slides view opens')
    await sleep(150)
  }
  const exitSlides = async () => {
    await evaluate(`document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.exit}"]').click()`)
    await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after slides exit')
    await sleep(100)
  }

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
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor mounted')
  await waitFor(async () => (await getDoc()).length > 0, 'initial document loaded')

  const fillsViewport = () => evaluate(`(() => {
    const root = document.querySelector('[data-testid="slides-view"]')
    const rect = root.getBoundingClientRect()
    return rect.left === 0 && rect.top === 0 &&
      rect.width === innerWidth && rect.height === innerHeight &&
      root.contains(document.elementFromPoint(1, 1)) &&
      root.contains(document.elementFromPoint(innerWidth - 1, innerHeight - 1))
  })()`)
  // The visual bounds fill the screen even when the inner slide layout is rotated.
  const slideLayout = (width, height) => evaluate(`(() => {
    const root = document.querySelector('[data-testid="slides-view"]')
    return root.clientWidth === ${width} && root.clientHeight === ${height}
  })()`)

  console.log('\n[0] Slides occupy the entire screen on desktop and mobile')
  await send('Page.bringToFront')
  await enterSlides()
  await waitFor(() => evaluate(`document.fullscreenElement?.contains(document.querySelector('[data-testid="slides-view"]'))`), 'the desktop slide tab requests native fullscreen')
  assert(await fillsViewport(), 'desktop slides fill the viewport')
  await exitSlides()
  assert(await evaluate(`!document.fullscreenElement`), 'exiting slides restores the window')

  await evaluate(`HTMLElement.prototype.requestFullscreen = undefined`)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
  await enterSlides()
  assert(await slideLayout(390, 844), 'a narrow desktop window is not rotated')
  await exitSlides()

  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  const mobileViewport = (width, height) =>
    send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true })
  await mobileViewport(390, 844)
  await enterSlides()
  assert(await fillsViewport(), 'portrait slides cover the editor without the Fullscreen API')
  assert(await slideLayout(844, 390), 'a portrait phone opens slides in landscape')
  await clickSlideButton(zh.slides.present)
  await waitFor(async () => (await readState()).presenting, 'mobile presentation starts')
  assert(await slideLayout(844, 390) && await fillsViewport(), 'presentation remains landscape on a portrait phone')
  await mobileViewport(844, 390)
  await waitFor(fillsViewport, 'landscape slides cover the editor after rotation')
  const landscape = await readState()
  assert(await slideLayout(844, 390) && landscape.renderedWidth > landscape.renderedHeight,
    'the canvas is upright in natural landscape')
  await mobileViewport(390, 844)
  await waitFor(fillsViewport, 'returning to portrait keeps the presentation full screen')
  assert(await slideLayout(844, 390), 'returning to portrait restores the landscape layout')
  await evaluate(`document.querySelector('[data-testid="slides-view"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }))`)
  await waitFor(async () => (await readState()).hasTopbar, 'touch reveals the exit button')
  await exitSlides()
  assert(await evaluate(`document.querySelector('.editor-view-bar').getBoundingClientRect().width <= innerWidth && innerWidth < innerHeight`),
    'exiting the presentation restores the portrait editor')
  await evaluate(`delete HTMLElement.prototype.requestFullscreen`)
  // Headless Chrome cannot physically rotate a device. Record the native API lifecycle.
  await evaluate(`(() => {
    window.orientationCalls = []
    screen.orientation.lock = async mode => { window.orientationCalls.push(mode) }
    screen.orientation.unlock = () => { window.orientationCalls.push('unlock') }
  })()`)
  await enterSlides()
  await waitFor(() => evaluate(`Boolean(document.fullscreenElement) && window.orientationCalls.includes('landscape')`),
    'native mobile fullscreen requests landscape')
  await exitSlides()
  assert(await evaluate(`window.orientationCalls.at(-1) === 'unlock'`), 'exiting releases the mobile orientation lock')
  await evaluate(`delete screen.orientation.lock; delete screen.orientation.unlock; delete window.orientationCalls`)
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await send('Emulation.clearDeviceMetricsOverride')

  console.log('\n[1] The fixed 1440×810 logical canvas is scaled, not recomposed')
  const denseBody = '这是一个没有图标也没有排版的普通中文段落，用来检验演示画布在真实投影尺寸下的可读内容量。'.repeat(2)
  const denseDoc = ['## 密度测试', '', Array.from({ length: 5 }, () => denseBody).join('\n\n')].join('\n')
  await setDoc(denseDoc)
  await enterSlides()
  // Test window resizing outside native fullscreen, which can lock screen dimensions.
  await evaluate(`document.fullscreenElement && document.exitFullscreen()`)
  await waitFor(() => evaluate(`!document.fullscreenElement`), 'windowed slide preview')
  let state = await readState()
  assert(state.logicalWidth === 1440 && state.logicalHeight === 810, 'the slide canvas keeps a 1440×810 logical size')
  assert(Math.abs(state.renderedWidth / state.renderedHeight - 16 / 9) < 0.01, 'the rendered canvas is still 16:9')
  assert(state.scale > 0 && state.scale < 1, 'the preview fits the canvas into the available stage')
  assert(state.fontH2 === '36.8px' && state.fontBody === '22.4px', 'slide type uses the logical canvas sizes')
  assert(state.max <= 1, 'the 440-char dense page fits at the logical canvas instead of depending on the window size')
  const baseline = { scrollHeight: state.scrollHeight, clientHeight: state.clientHeight, h2: state.fontH2, body: state.fontBody }
  const baselineScale = state.scale
  const baselineRenderedWidth = state.renderedWidth
  const topbar = await evaluate(`(() => {
    const bar = document.querySelector('[data-testid="slides-topbar"]')
    const title = bar.querySelector('[data-testid="slides-topbar-title"]')
    const barRect = bar.getBoundingClientRect()
    const titleRect = title.getBoundingClientRect()
    return {
      text: bar.innerText,
      title: title.innerText.trim(),
      centerDelta: Math.abs((titleRect.left + titleRect.right) / 2 - (barRect.left + barRect.right) / 2),
      footer: document.querySelector('[data-testid="slides-footer"]')?.innerText ?? '',
    }
  })()`)
  assert(!/第 \d+ \/ \d+ 页/.test(topbar.text), 'the topbar no longer displays the page counter')
  assert(topbar.title === '密度测试' && topbar.centerDelta <= 2, 'the current slide title is centered in the topbar')
  assert(/1 \/ 1/.test(topbar.footer), 'the bottom page control still shows the page number')

  await send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 1, mobile: false })
  await waitFor(async () => (await readState()).scale < baselineScale, 'canvas scales down after resize')
  state = await readState()
  assert(state.renderedWidth < baselineRenderedWidth, 'a smaller window shrinks the rendered canvas width')
  assert(state.scale < baselineScale, 'the scale factor drops in a smaller window')
  assert(state.scrollHeight === baseline.scrollHeight && state.clientHeight === baseline.clientHeight, 'the slide keeps exactly the same layout height')
  assert(state.fontH2 === baseline.h2 && state.fontBody === baseline.body, 'font sizes and line breaks do not change with the viewport')
  assert(state.max <= 1, 'a page that fits at 1440 still fits at 800 without a scrollbar')
  const narrowTopbar = await evaluate(`(() => {
    const bar = document.querySelector('[data-testid="slides-topbar"]')
    const title = bar.querySelector('[data-testid="slides-topbar-title"]')
    const barRect = bar.getBoundingClientRect()
    const titleRect = title.getBoundingClientRect()
    return { centerDelta: Math.abs((titleRect.left + titleRect.right) / 2 - (barRect.left + barRect.right) / 2) }
  })()`)
  assert(narrowTopbar.centerDelta <= 2, 'the slide title stays centered below the desktop breakpoint')
  await send('Emulation.clearDeviceMetricsOverride')
  await waitFor(async () => (await readState()).scale === baselineScale, 'canvas scale restored')

  await evaluate(`document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.theme}"]').click()`)
  await waitFor(() => evaluate(`document.querySelectorAll('[role="menuitemradio"]').length === 5`), 'theme menu opens')
  assert(true, 'the theme menu still offers all five presets')
  await evaluate(`Array.from(document.querySelectorAll('[role="menuitemradio"]')).find((button) => button.textContent.includes(${JSON.stringify(zh.slides.themeMidnight)})).click()`)
  await waitFor(
    () => evaluate(`document.querySelector('.slides-canvas')?.getAttribute('data-slide-theme') === 'midnight'`),
    'midnight theme applies'
  )
  assert(
    await evaluate(`localStorage.getItem('mdp_slides_theme_v1') === 'midnight'`),
    'the chosen theme is remembered'
  )
  await evaluate(`document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.theme}"]').click()`)
  await evaluate(`Array.from(document.querySelectorAll('[role="menuitemradio"]')).find((button) => button.textContent.includes(${JSON.stringify(zh.slides.themeClassic)})).click()`)
  await waitFor(
    () => evaluate(`document.querySelector('.slides-canvas')?.getAttribute('data-slide-theme') === 'classic'`),
    'restore classic theme'
  )
  await exitSlides()

  console.log('\n[2] Page navigation never turns into in-slide scrolling')
  const longParagraph = '这是一段用于测试超出一页的长内容。'.repeat(150)
  await setDoc(
    ['## 长页', '', longParagraph, '', '<!-- slide -->', '', '## 中页', '', '短内容。', '', '<!-- slide -->', '', '## 末页', '', '短尾页。'].join('\n')
  )
  await enterSlides()
  state = await readState()
  assert(state.total === 3, 'the navigation document has three slides')
  assert(state.max > 100, 'the first slide really overflows the fixed canvas')
  assert(state.nextDisabled === false && state.prevDisabled === true, 'navigation buttons follow the page index, not scroll edges')
  await clickSlideButton(zh.slides.next)
  await waitPage(2)
  state = await readState()
  assert(state.top === 0, 'the next button moves to the next slide and starts at its top')
  await clickSlideButton(zh.slides.previous)
  await waitPage(1)
  state = await readState()
  assert(state.top === 0, 'going back to an overflowing slide also starts at its top')
  assert(state.prevDisabled === true && state.nextDisabled === false, 'button state still depends only on the page index')

  await press('ArrowDown')
  state = await readState()
  assert(state.page === 1 && state.top > 0, 'ArrowDown still scrolls an overflowing page as a reading fallback')
  assert(state.prevDisabled === true, 'scrolling does not enable the previous-page button')
  await clickSlideButton(zh.slides.next)
  await waitPage(2)
  assert((await readState()).top === 0, 'clicking next after scrolling still goes to slide 2')
  await press('ArrowLeft')
  await waitPage(1)
  assert((await readState()).top === 0, 'ArrowLeft goes to the previous page')
  await press('ArrowRight')
  await waitPage(2)
  await press(' ')
  await waitPage(3)
  await press(' ', true)
  await waitPage(2)
  await press('PageUp')
  await waitPage(1)
  await press('PageDown')
  await waitPage(2)
  await press('Home')
  await waitPage(1)
  await press('End')
  await waitPage(3)
  await press('Home')
  await waitPage(1)
  assert(true, 'horizontal arrow keys, Space, PageUp/PageDown, Home and End all navigate slides')
  await clickSlideButton(zh.slides.next)
  await waitPage(2)
  await exitSlides()
  await enterSlides()
  assert((await readState()).page === 2, 'reopening the same deck in the tab resumes the last slide')
  await press('Home')
  await waitPage(1)

  console.log('\n[3] The overview supports direct jumps and closing with Escape')
  await press('g')
  await waitFor(async () => (await readState()).overviewOpen, 'overview opens with G')
  const overview = await evaluate(`(() => {
    const root = document.querySelector('[data-testid="slides-overview"]')
    return {
      items: root.querySelectorAll('ol > li > button').length,
      current: Array.from(root.querySelectorAll('ol > li > button')).findIndex((button) => button.getAttribute('aria-current') === 'true') + 1,
      text: root.innerText,
    }
  })()`)
  assert(overview.items === 3, 'the overview lists all three slides')
  assert(overview.current === 1, 'the overview highlights the current slide')
  await pressTab(true)
  assert(
    await evaluate(`Boolean(document.activeElement?.closest('[data-testid="slides-overview"]'))`),
    'Shift+Tab stays inside the open outline dialog'
  )
  await screenshot('overview')
  await evaluate(`document.querySelectorAll('[data-testid="slides-overview"] ol > li > button')[2].click()`)
  await waitPage(3)
  assert((await readState()).overviewOpen === false, 'choosing an outline item closes the overview')
  await press('g')
  await waitFor(async () => (await readState()).overviewOpen, 'overview reopens')
  await press('Escape')
  state = await readState()
  assert(state.overviewOpen === false && state.page === 3, 'Escape closes the overview without leaving the slide view')

  console.log('\n[4] Presentation mode hides the interface, reveals it on pointer movement, and handles black/white screen')
  await press('ArrowLeft')
  await waitPage(2)
  await evaluate(`document.querySelector('[data-testid="slides-view"] button[aria-label="${zh.slides.present}"]').click()`)
  await waitFor(async () => (await readState()).presenting, 'presentation mode starts')
  state = await readState()
  assert(state.presenting === true && state.page === 2, 'presentation starts from the current slide')
  assert(state.hasTopbar === false && state.hasFooter === false, 'all presentation chrome is hidden')
  assert(state.chromeVisible === false, 'the chrome visibility flag is set for tests and pointer behaviour')
  assert(await evaluate(`document.activeElement?.getAttribute('data-testid') === 'slides-view'`), 'keyboard focus moves to the slide dialog')
  assert(await evaluate(`document.body.classList.contains('cursor-none') || document.querySelector('[data-testid="slides-view"]').classList.contains('cursor-none')`), 'the cursor is hidden while presenting')
  assert(await evaluate(`Boolean(document.querySelector('[data-testid="slides-presenting-hint"]'))`), 'a short ESC hint is shown when presentation starts')
  await screenshot('presentation')

  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 420 })
  await waitFor(async () => (await readState()).hasTopbar, 'pointer movement reveals the controls')
  assert((await readState()).chromeVisible === true, 'pointer movement sets chrome visible')
  const scaleWithChrome = (await readState()).scale
  await screenshot('presentation-controls')
  await evaluate(`document.querySelector('[data-testid="slides-topbar"] button').focus()`)
  await sleep(2800)
  assert((await readState()).hasTopbar === true, 'controls stay visible while a button inside them has keyboard focus')
  await evaluate(`document.querySelector('[data-testid="slides-view"]').focus()`)
  await waitFor(async () => !(await readState()).hasTopbar, 'controls hide again after the idle delay', 10000)
  const scaleWithoutChrome = (await readState()).scale
  assert(Math.abs(scaleWithoutChrome - scaleWithChrome) < 0.01, 'controls auto-hide after focus leaves without changing the slide layout')
  await pressTab()
  await waitFor(async () => (await readState()).hasTopbar, 'Tab reveals hidden presentation controls for keyboard users')
  await pressTab()
  assert(
    await evaluate(`Boolean(document.activeElement?.closest('[data-testid="slides-topbar"]'))`),
    'a second Tab focuses a control inside the revealed topbar'
  )

  await press('g')
  await waitFor(async () => (await readState()).overviewOpen, 'G opens the overview while presenting')
  await press('Escape')
  assert((await readState()).overviewOpen === false, 'Escape first closes an overlay in presentation mode')

  await press('b')
  state = await readState()
  assert(state.blackout?.includes('bg-black') === true, 'B switches to a black screen')
  await press('b')
  assert((await readState()).blackout === null, 'B again restores the slide')
  await press('w')
  assert((await readState()).blackout?.includes('bg-white') === true, 'W switches to a white screen')
  await press('Escape')
  state = await readState()
  assert(state.blackout === null && state.presenting === true, 'Escape clears the blackout before leaving the presentation')
  await press('Escape')
  await waitFor(async () => !(await readState()).presenting, 'presentation mode ends')
  state = await readState()
  assert(state.hasTopbar === true && state.page === 2, 'after Esc the current slide stays open with the toolbar restored')

  console.log('\n[5] Preflight reports the real overflowing page and blocks a truncated PDF export')
  await press('Home')
  await waitPage(1)
  state = await readState()
  assert(state.overflowBadge === 'true', 'the current overflowing slide is flagged in the toolbar')
  await press('ArrowRight')
  await waitPage(2)
  await evaluate(`document.querySelector('[data-testid="slides-overflow-badge"]').click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="slides-preflight"]'))`), 'preflight dialog opens')
  await waitFor(
    () => evaluate(`document.querySelector('[data-testid="slides-preflight"]')?.innerText.includes('1 页超出画布') === true`),
    'preflight finishes',
    30000
  )
  let preflightText = await evaluate(`document.querySelector('[data-testid="slides-preflight"]').innerText`)
  assert(preflightText.includes(zh.slides.checkIssues.replace('{{count}}', '1')), 'the preflight reports one overflowing slide')
  assert(preflightText.includes('长页') && preflightText.includes('1 / 3'), 'the report names the page and lets the user jump to it')
  await screenshot('preflight')
  await pressTab(true)
  assert(
    await evaluate(`Boolean(document.activeElement?.closest('[data-testid="slides-preflight"]'))`),
    'Shift+Tab stays inside the open preflight dialog'
  )
  await evaluate(`document.querySelector('[data-testid="slides-preflight"] ul button').click()`)
  await waitPage(1)
  assert((await readState()).preflightOpen === false, 'clicking an overflow item jumps to that slide and closes the report')
  clearDownloads()
  await clickSlideButton(zh.slides.exportPdf)
  await waitFor(async () => (await readState()).preflightOpen, 'export with overflow reopens the report')
  await sleep(700)
  assert(
    fs.readdirSync(downloadDir).filter((name) => name.endsWith('.pdf')).length === 0,
    'an overflowing deck is not silently exported'
  )
  await press('Escape')
  assert((await readState()).preflightOpen === false, 'Escape closes the preflight report')
  await exitSlides()

  console.log('\n[6] The editor toolbar can insert a real slide break')
  await setDoc('## 一整页\n\n上半段。\n\n下半段。')
  await evaluate(`(() => {
    const view = document.querySelector('.cm-content').cmView.view
    const pos = view.state.doc.toString().indexOf('下半段。')
    view.dispatch({ selection: { anchor: pos } })
  })()`)
  await evaluate(`document.querySelector('[data-testid="editor-slide-break"]').click()`)
  await waitFor(async () => (await getDoc()).includes('<!-- slide -->'), 'slide break marker inserted')
  const splitDoc = await getDoc()
  assert(splitDoc.includes('<!-- slide -->'), 'the toolbar button inserts the explicit slide marker')
  await enterSlides()
  state = await readState()
  assert(state.total === 2, 'the inserted marker splits the page in the presentation')
  await clickSlideButton(zh.slides.next)
  await waitPage(2)
  const secondContent = await evaluate(`document.querySelector('.slides-document').innerText`)
  assert(secondContent.includes('下半段。'), 'the content after the break is on the new slide')
  await exitSlides()

  console.log('\n[7] A clean deck passes preflight, then exports one 16:9 PDF page per slide')
  await setDoc('## 第一页\n\n正文一\n\n<!-- slide -->\n\n## 第二页\n\n正文二')
  await enterSlides()
  await evaluate(`document.querySelector('[data-testid="slides-overflow-badge"]').click()`)
  await waitFor(
    () => evaluate(`document.querySelector('[data-testid="slides-preflight"]')?.innerText.includes('2 页检查通过') === true`),
    'clean preflight result',
    30000
  )
  assert(true, 'a clean 2-page deck reports that all slides passed')
  await press('Escape')
  clearDownloads()
  await clickSlideButton(zh.slides.exportPdf)
  const pdfFile = await waitForPdf()
  const fileName = path.basename(pdfFile)
  assert(fileName.endsWith('-slides.pdf'), 'the downloaded file is named as a slide PDF')
  const pdfInfo = execFileSync('pdfinfo', [pdfFile], { encoding: 'utf8' })
  assert(/Pages:\s+2\b/.test(pdfInfo), 'the PDF has one page per generated slide')
  assert(/Page size:\s+960 x 540 pts/.test(pdfInfo), 'the PDF pages are 16:9 (960 × 540 pt)')
  const images = execFileSync('pdfimages', ['-list', pdfFile], { encoding: 'utf8' })
    .split('\n')
    .filter((line) => /^\s*\d+\s+\d+\s+image\b/.test(line))
  assert(images.length === 2, 'both slide pages contain their captured slide image')
  assert(fs.statSync(pdfFile).size > 10_000, 'the PDF is not empty')
  console.log('  slide PDF:', fileName, '|', fs.statSync(pdfFile).size, 'bytes |', pdfInfo.split('\n').find((line) => line.startsWith('Pages:')))

  console.log('\n[8] Fullscreen slides keep keyboard focus inside')
  assert(await evaluate(`Boolean(document.querySelector('[data-testid="slides-view"][role="dialog"][aria-modal="true"]'))`), 'fullscreen slides are modal')
  await clickSlideButton(zh.slides.present)
  await waitFor(async () => (await readState()).presenting, 'presentation mode starts for keyboard check')
  await evaluate(`document.querySelector('[data-testid="slides-view"]').focus()`)
  let allInside = true
  for (let index = 0; index < 20; index += 1) {
    await pressTab()
    if (!(await evaluate(`Boolean(document.activeElement?.closest('[data-testid="slides-view"]'))`))) {
      allInside = false
      break
    }
  }
  assert(allInside, 'Tab never escapes to the page behind the presentation')
  await press('Escape')
  await waitFor(async () => !(await readState()).presenting, 'return to slide preview')
  await exitSlides()

  console.log('\n[9] Off-screen preflight loads images and handles consecutive Mermaid slides')
  const pixelPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9HX0sAAAAASUVORK5CYII='
  const mermaidA = '```mermaid\nflowchart LR\n  A[图片] --> B[下一页]\n```'
  const mermaidB = '```mermaid\nflowchart TD\n  C[流程] --> D[完成]\n```'
  await setDoc(
    [
      '## 图片页',
      '',
      `![像素图片](${pixelPng})`,
      '',
      '<!-- slide -->',
      '',
      '## 流程图 A',
      '',
      mermaidA,
      '',
      '<!-- slide -->',
      '',
      '## 流程图 B',
      '',
      mermaidB,
    ].join('\n')
  )
  await enterSlides()
  await waitFor(
    () => evaluate(`(() => {
      const image = document.querySelector('.slides-canvas img')
      return Boolean(image && image.complete && image.naturalWidth > 0)
    })()`),
    'slide image renders',
    20000
  )
  assert(true, 'the slide image renders in the preview')
  await evaluate(`document.querySelector('[data-testid="slides-overflow-badge"]').click()`)
  await waitFor(
    () => evaluate(`document.querySelector('[data-testid="slides-preflight"]')?.innerText.includes('3 页检查通过') === true`),
    'image and Mermaid preflight completes',
    30000
  )
  assert(true, 'preflight waits for the image and both Mermaid slides without hanging')
  await press('Escape')
  clearDownloads()
  await clickSlideButton(zh.slides.exportPdf)
  const mediaPdf = await waitForPdf()
  const mediaInfo = execFileSync('pdfinfo', [mediaPdf], { encoding: 'utf8' })
  assert(/Pages:\s+3\b/.test(mediaInfo), 'a deck with images and consecutive Mermaid slides exports three pages')
  assert(fs.statSync(mediaPdf).size > 20_000, 'the image/Mermaid slide PDF has real page content')
  await exitSlides()

  console.log('\n[10] Horizontal overflow inside a table scroller still fails the overflow gate')
  const wideColumns = Array.from({ length: 50 }, (_, index) => `列 ${index + 1}`)
  const wideTable = [
    `| ${wideColumns.join(' | ')} |`,
    `| ${wideColumns.map(() => '---').join(' | ')} |`,
    `| ${wideColumns.map((_, index) => `值 ${index + 1}`).join(' | ')} |`,
  ].join('\n')
  await setDoc(
    ['## 宽表', '', wideTable, '', '<!-- slide -->', '', '## 正常页', '', '短内容。'].join('\n')
  )
  await enterSlides()
  state = await readState()
  assert(
    state.overflowBadge === 'true',
    'the current-slide badge reports the table wrapper’s inner horizontal overflow'
  )
  await evaluate(`document.querySelector('[data-testid="slides-overflow-badge"]').click()`)
  await waitFor(
    () => evaluate(`document.querySelector('[data-testid="slides-preflight"]')?.innerText.includes('1 页超出画布') === true`),
    'wide-table preflight result',
    30000
  )
  const wideReport = await evaluate(`document.querySelector('[data-testid="slides-preflight"]').innerText`)
  assert(wideReport.includes('宽表'), 'the preflight identifies the wide table slide even though the outer scroll container does not overflow')
  await press('Escape')
  await exitSlides()

  console.log('\n[11] Closing an in-flight preflight cancels the export that started it')
  const manySlides = Array.from(
    { length: 20 },
    (_, index) => `## 第 ${index + 1} 页\n\n第 ${index + 1} 页的简短正文。`
  ).join('\n\n<!-- slide -->\n\n')
  await setDoc(manySlides)
  await enterSlides()
  clearDownloads()
  await clickSlideButton(zh.slides.exportPdf)
  await waitFor(async () => (await readState()).preflightOpen, 'export starts its preflight scan')
  await waitFor(
    () => evaluate(`document.querySelector('[data-testid="slides-preflight"]')?.innerText.includes(${JSON.stringify(zh.slides.checking)}) === true`),
    'export preflight is actively checking'
  )
  await press('Escape')
  assert((await readState()).preflightOpen === false, 'Escape dismisses the in-flight scan')
  await sleep(3500)
  state = await readState()
  assert(
    fs.readdirSync(downloadDir).filter((name) => name.endsWith('.pdf')).length === 0,
    'the canceled export never downloads a PDF in the background'
  )
  assert(state.exportDisabled === false, 'canceling the scan re-enables the export button instead of continuing it')
  await exitSlides()

  console.log('\nproblems captured:', problems.length)
  problems.forEach((problem) => console.log(problem))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL SLIDES PRESENTATION CHECKS PASSED')
} finally {
  try {
    ws?.close()
  } catch {}
  chrome.kill('SIGTERM')
  await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
  if (process.env.KEEP_SLIDES_PDF !== '1') {
    fs.rmSync(downloadDir, { recursive: true, force: true })
  } else {
    console.log('kept download dir:', downloadDir)
  }
}
