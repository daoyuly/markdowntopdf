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
    const input = document.querySelector('input[aria-label]')
    const header = input.closest('div.bg-white')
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

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL RESPONSIVE HEADER CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
