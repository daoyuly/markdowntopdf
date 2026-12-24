import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.CDP_PORT || 9266)
const localeDir = process.argv[3] ?? path.join(webRoot, 'src/i18n/locales')
const localeCodes = fs.readdirSync(localeDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-responsive-'))
const chrome = spawn(process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,1000', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore'] })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const problems = []
let ws

try {
  for (let i = 0; i < 120; i += 1) { try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break } catch {} await sleep(100) }
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej) })
  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result) }
    else if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 300))
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value }
  const waitFor = async (check, message, timeout = 15000) => { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(100) } throw new Error('TIMEOUT: ' + message) }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }

  const resize = (width, height = 1000) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const waitEditor = () => waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor ready')
  const reloadEditor = async () => {
    await evaluate(`window.__mdpResponsiveReload = 1`)
    await send('Page.reload')
    await waitFor(() => evaluate(`window.__mdpResponsiveReload === undefined && Boolean(document.querySelector('.cm-content'))`), 'editor after reload')
  }
  const measureAfterTyping = () => evaluate(`(async () => {
    const header = document.querySelector('.shanye-header')
    const editor = document.querySelector('.editor-container')
    const heights = new Set()
    const timer = setInterval(() => heights.add(Math.round(header.getBoundingClientRect().height)), 25)
    const view = document.querySelector('.cm-content').cmView.view
    view.dispatch({ changes: { from: view.state.doc.length, insert: 'x' }, selection: { anchor: view.state.doc.length + 1 } })
    await new Promise((resolve) => setTimeout(resolve, 900))
    clearInterval(timer)
    const rect = header.getBoundingClientRect()
    const er = editor.getBoundingClientRect()
    return {
      headerHeights: [...heights],
      headerWidth: Math.round(rect.width),
      editorTop: Math.round(er.top),
      editorHeight: Math.round(er.height),
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      buttonsWithoutName: [...header.querySelectorAll('button')].filter((b) => !(b.getAttribute('aria-label') || b.textContent.trim())).length,
    }
  })()`)

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh') } catch (e) {}" })

  console.log('\n[1] header height stays fixed while auto-save status changes')
  for (const width of [1440, 1280, 1100, 1024, 960, 900, 860, 800, 700]) {
    await resize(width)
    await evaluate(`window.__mdpResponsiveNav = 1`)
    await send('Page.navigate', { url: appUrl + '/' })
    await waitFor(() => evaluate(`window.__mdpResponsiveNav === undefined && Boolean(document.querySelector('.cm-content'))`), 'editor after navigation')
    await sleep(300)
    const m = await measureAfterTyping()
    console.log(' ', width, m.headerHeights, 'editorHeight', m.editorHeight, 'docWidth', m.documentWidth)
    assert(m.headerHeights.length === 1, 'header height is stable during typing at ' + width + 'px')
    assert(m.documentWidth <= m.viewportWidth + 1, 'no horizontal overflow at ' + width + 'px')
    assert(m.buttonsWithoutName === 0, 'header buttons keep accessible names at ' + width + 'px')
    if (width >= 900) assert(m.headerHeights[0] <= 82, 'header is compact at ' + width + 'px')
  }

  console.log('\n[2] all 28 locales keep the header stable at 900px')
  await resize(900)
  for (const code of [...localeCodes].sort()) {
    await evaluate(`localStorage.setItem('i18nextLng', ${JSON.stringify(code)})`)
    await reloadEditor()
    await sleep(150)
    const m = await measureAfterTyping()
    if (m.headerHeights.length !== 1 || m.documentWidth > m.viewportWidth + 1) {
      throw new Error('layout not stable for ' + code + ': ' + JSON.stringify(m))
    }
  }
  assert(true, 'all ' + localeCodes.length + ' locales keep a fixed header height and no overflow at 900px')

  console.log('\n[3] compact labels adapt to viewport while keeping accessible names')
  await evaluate(`localStorage.setItem('i18nextLng', 'zh')`)
  await resize(900)
  await reloadEditor(); await sleep(200)
  assert(!(await evaluate(`document.body.innerText.includes('下载 PDF')`)), 'long button labels collapse at 900px')
  await resize(1440); await reloadEditor(); await sleep(200)
  assert(await evaluate(`document.body.innerText.includes('下载 PDF')`), 'full button labels return at 1440px')

  console.log('\n[4] phone widths: sidebar collapses and the editor stays usable')
  const setMobile = (width, height = 844) =>
    send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 2, mobile: true, screenWidth: width, screenHeight: height,
    })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  const navigateEditor = async () => {
    await evaluate(`window.__mdpResponsiveNav = 1`)
    await send('Page.navigate', { url: appUrl + '/' })
    await waitFor(() => evaluate(`window.__mdpResponsiveNav === undefined && Boolean(document.querySelector('.cm-content'))`), 'editor after navigation')
  }
  const measureMobile = () => evaluate(`(() => {
    const header = document.querySelector('.shanye-header')
    const toggle = document.querySelector('#sidebar-toggle')
    const aside = document.querySelector('aside')
    const scrollRows = [...document.querySelectorAll('.editor-scroll-x')]
    const viewBar = scrollRows[0]
    const visibleHeaderButtons = [...header.querySelectorAll('button')].filter((b) => b.getClientRects().length > 0)
    return {
      asideVisibility: getComputedStyle(aside).visibility,
      toggleVisible: toggle.getBoundingClientRect().width > 0 && getComputedStyle(toggle).display !== 'none',
      toggleLabel: toggle.getAttribute('aria-label') || '',
      toggleControls: toggle.getAttribute('aria-controls'),
      expanded: toggle.getAttribute('aria-expanded'),
      unnamedHeaderButtons: visibleHeaderButtons.filter((b) => !(b.getAttribute('aria-label') || b.textContent.trim())).length,
      viewBarHeight: Math.round(viewBar.getBoundingClientRect().height),
      viewBarButtonsWrapped: [...viewBar.querySelectorAll('button')].filter((b) => getComputedStyle(b).whiteSpace !== 'nowrap').length,
      coarsePointer: matchMedia('(pointer: coarse)').matches,
      smallTouchTargets: [...visibleHeaderButtons, ...scrollRows.flatMap((row) => [...row.querySelectorAll('button')])].filter((b) => b.getClientRects().length > 0 && b.getBoundingClientRect().height < 43.5).length,
      viewBarOverflow: viewBar.scrollWidth - viewBar.clientWidth,
      toolbarOverflow: scrollRows[1].scrollWidth - scrollRows[1].clientWidth,
      editorHeight: Math.round(document.querySelector('.editor-container').getBoundingClientRect().height),
    }
  })()`)

  for (const width of [320, 360, 375, 390, 414, 430, 640, 768, 1023]) {
    await setMobile(width)
    await navigateEditor()
    await sleep(300)
    const m = await measureAfterTyping()
    const s = await measureMobile()
    console.log(' ', width, m.headerHeights, 'editorHeight', m.editorHeight, JSON.stringify(s))
    assert(m.headerHeights.length === 1, 'phone header height is stable during typing at ' + width + 'px')
    assert(m.documentWidth <= m.viewportWidth + 1, 'phone has no horizontal overflow at ' + width + 'px')
    assert(m.buttonsWithoutName === 0 && s.unnamedHeaderButtons === 0, 'phone header controls keep accessible names at ' + width + 'px')
    assert(s.asideVisibility === 'hidden' && s.toggleVisible, 'sidebar is off-canvas and its toggle is visible at ' + width + 'px')
    assert(s.toggleLabel && s.toggleControls === 'documents-sidebar' && s.expanded === 'false', 'mobile menu toggle is described and collapsed at ' + width + 'px')
    assert(s.viewBarButtonsWrapped === 0 && s.viewBarHeight <= 44, 'view-mode labels stay on one line at ' + width + 'px')
    assert(s.coarsePointer && s.smallTouchTargets === 0, 'touch controls are at least 44px tall at ' + width + 'px')
    if (width >= 680) assert(s.viewBarOverflow === 0, 'the view-mode actions fit without scrolling at ' + width + 'px')
    assert(s.editorHeight >= 220, 'editor keeps usable height at ' + width + 'px')
  }

  console.log('\n[4a] Fullscreen writing hides mobile chrome and keeps an exit')
  await setMobile(390)
  await evaluate(`document.querySelector('.manuscript-fullscreen').click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-fullscreen-writing]'))`), 'fullscreen writing')
  for (const [width, height] of [[390, 844], [844, 390], [390, 360], [390, 844]]) {
    await setMobile(width, height)
    await waitFor(() => evaluate(`(() => {
      const hidden = ['.shanye-header', '.app-height > footer', '.manuscript-meta', '.manuscript-count']
        .every(selector => document.querySelector(selector).getClientRects().length === 0)
      const exit = document.querySelector('.manuscript-fullscreen').getBoundingClientRect()
      return hidden && exit.width >= 44 && exit.height >= 44 && exit.bottom <= innerHeight && exit.right <= innerWidth
    })()`), 'fullscreen layout at ' + width + 'x' + height)
  }
  await evaluate(`document.querySelector('.manuscript-fullscreen').click()`)
  await waitFor(() => evaluate(`['.shanye-header', '.app-height > footer', '.manuscript-meta', '.manuscript-count']
    .every(selector => document.querySelector(selector).getClientRects().length > 0)`), 'restore normal mobile layout')

  console.log('\n[4b] every locale fits at 390px; RTL drawer opens from the inline start')
  await setMobile(390)
  for (const code of [...localeCodes].sort()) {
    await evaluate(`localStorage.setItem('i18nextLng', ${JSON.stringify(code)})`)
    await reloadEditor()
    await sleep(80)
    const s = await evaluate(`(() => {
      const viewBar = document.querySelector('.editor-scroll-x')
      return {
        width: document.documentElement.scrollWidth,
        viewport: innerWidth,
        viewBarButtonsWrapped: [...viewBar.querySelectorAll('button')].filter((b) => getComputedStyle(b).whiteSpace !== 'nowrap').length,
        viewBarHeight: Math.round(viewBar.getBoundingClientRect().height),
      }
    })()`)
    if (s.width > s.viewport + 1 || s.viewBarButtonsWrapped !== 0 || s.viewBarHeight > 44) {
      throw new Error('mobile layout not stable for ' + code + ': ' + JSON.stringify(s))
    }
  }
  assert(true, 'all ' + localeCodes.length + ' locales fit a 390px viewport without overflow')

  await evaluate(`localStorage.setItem('i18nextLng', 'ar')`)
  await reloadEditor()
  await sleep(100)
  const rtlDrawer = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const aside = document.querySelector('aside')
    document.querySelector('#sidebar-toggle').click()
    for (let i = 0; i < 60; i += 1) { if (getComputedStyle(aside).visibility === 'visible') break; await sleep(20) }
    await sleep(300)
    const rect = aside.getBoundingClientRect()
    const result = { dir: document.documentElement.dir, left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await sleep(100)
    result.closed = getComputedStyle(aside).visibility === 'hidden'
    return result
  })()`)
  assert(rtlDrawer.dir === 'rtl' && rtlDrawer.right === 390 && rtlDrawer.left >= 0 && rtlDrawer.width === 288 && rtlDrawer.closed, 'RTL drawer opens from the right edge and closes')

  await evaluate(`localStorage.setItem('i18nextLng', 'zh')`)
  await reloadEditor()

  console.log('\n[5] mobile drawer interactions')
  await setMobile(390)
  await navigateEditor()
  await sleep(300)
  const drawerResult = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const aside = document.querySelector('aside')
    const toggle = document.querySelector('#sidebar-toggle')
    const shown = () => getComputedStyle(aside).visibility === 'visible'
    const waitShown = async (want) => { for (let i = 0; i < 60; i += 1) { if (shown() === want) return true; await sleep(20) } return false }
    const overlay = () => document.querySelector('div[class*="bg-black"]')
    const result = {}
    result.initialHidden = !shown()
    toggle.click()
    result.opened = await waitShown(true)
    await sleep(300)
    const rect = aside.getBoundingClientRect()
    result.drawerAtLeft = Math.round(rect.left) === 0
    result.drawerWidth = Math.round(rect.width)
    result.expanded = toggle.getAttribute('aria-expanded')
    result.focusInDrawer = aside.contains(document.activeElement)
    result.overlayVisible = Boolean(overlay())
    result.dialogRole = aside.getAttribute('role')
    result.ariaModal = aside.getAttribute('aria-modal')
    const focusable = [...aside.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.getClientRects().length > 0)
    if (focusable.length > 0) {
      focusable[focusable.length - 1].focus()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
      result.focusTrapped = document.activeElement === focusable[0]
    }
    overlay().click()
    result.closedByBackdrop = await waitShown(false)
    result.collapsed = toggle.getAttribute('aria-expanded')
    result.focusReturned = document.activeElement === toggle

    toggle.click(); await waitShown(true)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    result.closedByEscape = await waitShown(false)

    toggle.click(); await waitShown(true)
    const closeButton = aside.querySelector('button[aria-label="关闭"]')
    result.hasCloseButton = Boolean(closeButton)
    closeButton.click()
    result.closedByCloseButton = await waitShown(false)

    toggle.click(); await waitShown(true)
    const deleteButton = aside.querySelector('button[aria-label^="删除"]')
    result.deleteVisibleWithoutHover = Boolean(deleteButton) && getComputedStyle(deleteButton).opacity === '1'

    const newButton = [...aside.querySelectorAll('button')].find((b) => b.textContent.includes('新建'))
    newButton.click()
    result.closedByNewDocument = await waitShown(false)
    await sleep(150)
    result.newDocumentTitle = document.querySelector('.manuscript-meta input').value
    result.editorFocusedAfterNewDocument = Boolean(document.activeElement.closest && document.activeElement.closest('.cm-editor'))

    toggle.click(); await waitShown(true)
    const docButton = [...aside.querySelectorAll('button[title]')].find((b) => !b.getAttribute('aria-label') && b.title === 'Markdown to PDF')
    result.hasDocumentEntry = Boolean(docButton)
    docButton.click()
    result.closedBySelectingDocument = await waitShown(false)
    await sleep(150)
    result.selectedDocumentTitle = document.querySelector('.manuscript-meta input').value

    document.querySelector('.shanye-more > button').click()
    await sleep(100)
    document.querySelector('button[aria-haspopup="listbox"]').click()
    await sleep(150)
    const listbox = document.querySelector('[role="listbox"]')
    if (listbox) {
      const lr = listbox.getBoundingClientRect()
      result.languageMenu = {
        left: Math.round(lr.left), right: Math.round(lr.right), top: Math.round(lr.top), bottom: Math.round(lr.bottom),
        viewportWidth: innerWidth, viewportHeight: innerHeight, pageWidth: document.documentElement.scrollWidth,
      }
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await sleep(100)
    result.languageMenuClosedByEscape = !document.querySelector('[role="listbox"]')

    return result
  })()`)
  console.log(' ', JSON.stringify(drawerResult))
  assert(drawerResult.initialHidden, 'drawer starts closed at 390px')
  assert(drawerResult.opened && drawerResult.drawerAtLeft && drawerResult.expanded === 'true', 'menu button opens the drawer')
  assert(drawerResult.drawerWidth <= 332, 'drawer leaves part of the editor visible')
  assert(drawerResult.focusInDrawer, 'focus moves into the drawer when it opens')
  assert(drawerResult.overlayVisible, 'drawer has a backdrop')
  assert(drawerResult.dialogRole === 'dialog' && drawerResult.ariaModal === 'true', 'drawer exposes modal dialog semantics while open')
  assert(drawerResult.focusTrapped, 'Tab focus stays inside the open drawer')
  assert(drawerResult.closedByBackdrop && drawerResult.collapsed === 'false' && drawerResult.focusReturned, 'backdrop closes the drawer and returns focus to the toggle')
  assert(drawerResult.closedByEscape, 'Escape closes the drawer')
  assert(drawerResult.hasCloseButton && drawerResult.closedByCloseButton, 'drawer has a close button')
  assert(drawerResult.deleteVisibleWithoutHover, 'delete buttons are visible without hover on phones')
  assert(drawerResult.closedByNewDocument && drawerResult.newDocumentTitle === '未命名文档' && drawerResult.editorFocusedAfterNewDocument, 'new document closes the drawer and focuses the editor')
  assert(drawerResult.hasDocumentEntry && drawerResult.closedBySelectingDocument && drawerResult.selectedDocumentTitle === 'Markdown to PDF', 'selecting a document closes the drawer')
  assert(drawerResult.languageMenu && drawerResult.languageMenu.left >= 0 && drawerResult.languageMenu.right <= drawerResult.languageMenu.viewportWidth && drawerResult.languageMenu.bottom <= drawerResult.languageMenu.viewportHeight && drawerResult.languageMenu.pageWidth <= drawerResult.languageMenu.viewportWidth + 1, 'language menu stays inside the phone viewport')
  assert(drawerResult.languageMenuClosedByEscape, 'Escape closes the language menu')

  console.log('\n[6] content and auth pages stay within phone width')
  for (const route of ['/help', '/terms', '/privacy', '/login', '/register']) {
    await evaluate(`window.__mdpResponsiveNav = 1`)
    await send('Page.navigate', { url: appUrl + route })
    await waitFor(() => evaluate(`window.__mdpResponsiveNav === undefined && document.readyState === 'complete' && Boolean(document.querySelector('h1, form'))`), 'loaded ' + route)
    await sleep(200)
    const info = await evaluate(`({ width: document.documentElement.scrollWidth, viewport: innerWidth })`)
    assert(info.width <= info.viewport + 1, route + ' has no horizontal overflow at 390px')
  }

  console.log('\n[7] document drawer remains accessible on desktop at 1024px')
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await resize(1024)
  await navigateEditor()
  await sleep(200)
  const desktopState = await evaluate(`(() => {
    const aside = document.querySelector('aside')
    const toggle = document.querySelector('#sidebar-toggle')
    return {
      asideVisibility: getComputedStyle(aside).visibility,
      asideWidth: Math.round(aside.getBoundingClientRect().width),
      toggleDisplay: getComputedStyle(toggle).display,
      overflow: document.documentElement.scrollWidth <= innerWidth + 1,
    }
  })()`)
  assert(desktopState.asideVisibility === 'hidden' && desktopState.asideWidth > 0, 'desktop drawer starts collapsed at 1024px')
  assert(desktopState.toggleDisplay !== 'none', 'drawer toggle stays visible at 1024px')
  assert(desktopState.overflow, 'no horizontal overflow after returning to desktop layout')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL RESPONSIVE CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
