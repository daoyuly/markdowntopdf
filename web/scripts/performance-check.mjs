import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const port = Number(process.env.CDP_PORT || 9278)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-performance-'))
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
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
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result) }
    else if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 400))
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value }
  const waitFor = async (check, message, timeout = 30000) => { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(80) } throw new Error('TIMEOUT: ' + message) }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }
  const resources = () => evaluate(`performance.getEntriesByType('resource').map((r) => ({ name: r.name, start: Math.round(r.startTime), initiator: r.initiatorType }))`)
  const hasResource = async (fragment) => (await resources()).some((entry) => entry.name.includes(fragment))
  const buttonCenter = (text) => evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`)

  console.log('\n[1] initial HTML preloads the editor chunk')
  const html = await fetch(appUrl + '/').then((r) => r.text())
  const editorLink = html.match(/<link rel="modulepreload" crossorigin href="([^"]*\/Editor-[^"]+\.js)">/)
  assert(Boolean(editorLink), 'index HTML contains a modulepreload link for the Editor chunk')
  assert(/<link rel="modulepreload" crossorigin href="[^"]*\/vendor-[^"]+\.js">/.test(html), 'index HTML keeps the React vendor modulepreload')

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable')
  await send('Network.setCacheDisabled', { cacheDisabled: true })
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (e) {}" })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor ready')
  await waitFor(async () => (await resources()).some((entry) => /\/Editor-[^/]+\.js$/.test(entry.name)), 'Editor resource loaded')
  await sleep(300)

  console.log('\n[2] heavy editor views stay lazy until intent')
  assert(await evaluate(`Boolean(document.querySelector('link[rel="modulepreload"][href*="/Editor-"]'))`), 'the Editor preload link is present in the live document')
  let list = await resources()
  assert(list.some((entry) => /\/Editor-[^/]+\.js$/.test(entry.name)), 'Editor chunk loaded for the first screen')
  for (const fragment of ['MarkdownPreview-', 'MindMapView-', 'SlidesView-', 'DrawingModal-']) {
    assert(!list.some((entry) => entry.name.includes(fragment)), fragment + ' is not loaded before any intent')
  }
  const editorEntry = list.find((entry) => /\/Editor-[^/]+\.js$/.test(entry.name))
  const nav = await evaluate(`(() => { const n = performance.getEntriesByType('navigation')[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), paint: Math.round(performance.getEntriesByType('paint').find((p) => p.name === 'first-contentful-paint')?.startTime ?? 0) }; })()`)
  console.log('  Editor request start:', editorEntry.start, 'DCL:', nav.dcl, 'FCP:', nav.paint)
  assert(editorEntry.start <= nav.dcl, 'Editor request starts in the HTML preload window rather than after boot')

  console.log('\n[3] hover prefetches the Preview chunk without switching views')
  const previewPoint = await buttonCenter(zh.editor.preview)
  assert(Boolean(previewPoint), 'preview button is present')
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: previewPoint.x, y: previewPoint.y })
  await waitFor(async () => await hasResource('MarkdownPreview-'), 'MarkdownPreview prefetch after hover', 20000)
  assert(true, 'hovering the Preview button prefetches MarkdownPreview')
  assert(await evaluate(`Boolean(document.querySelector('.cm-content')) && !document.querySelector('[data-testid="mindmap-view"]')`), 'prefetching does not switch the current editor view')
  list = await resources()
  assert(list.filter((entry) => entry.name.includes('MarkdownPreview-')).length === 1, 'the prefetched chunk is requested only once')

  console.log('\n[4] keyboard focus prefetches another lazy view')
  const mindmapPoint = await buttonCenter(zh.mindmap.title)
  assert(Boolean(mindmapPoint), 'mindmap button is present')
  await evaluate(`Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(zh.mindmap.title)}).focus()`)
  await waitFor(async () => await hasResource('MindMapView-'), 'MindMapView prefetch after focus', 20000)
  assert(true, 'focusing the Mind map button prefetches MindMapView')
  assert(await evaluate(`Boolean(document.querySelector('.cm-content'))`), 'keyboard focus prefetch also leaves the editor view intact')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL PERFORMANCE CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
