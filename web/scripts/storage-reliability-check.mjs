import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4173').replace(/\/+$/, '')
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9241)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-reliability-'))
const problems = []

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const launchChrome = (debugPort) => spawn(chromePath, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter',
  `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profileDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,1000', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore'] })

async function connect(debugPort) {
  for (let i = 0; i < 120; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok) break } catch {}
    await sleep(100)
  }
  const target = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' }).then((r) => r.json())
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej) })
  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id)
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result)
    } else if (m.method === 'Runtime.exceptionThrown') {
      problems.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 400))
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300))
    }
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails))
    return r.result.value
  }
  await send('Page.enable'); await send('Runtime.enable')
  return { ws, send, evaluate }
}

let chrome = launchChrome(port)
let conn = await connect(port)
let { ws, send, evaluate } = conn

const waitFor = async (check, message, timeout = 15000) => {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try { if (await check()) return } catch {}
    await sleep(90)
  }
  throw new Error('TIMEOUT: ' + message)
}
const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }
const getDoc = () => evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
const replaceDoc = (text) => evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: 0 } }); return v.state.doc.length })()`)
const storedHas = (text) => evaluate(`(() => { try { const w = JSON.parse(localStorage.getItem('mdp_workspace_v1') || 'null'); return Boolean(w && w.documents && w.documents.some((d) => d.content.includes(${JSON.stringify(text)}))); } catch { return false; } })()`)
const readStorage = () => evaluate(`localStorage.getItem('mdp_workspace_v1')`)

try {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh') } catch (e) {}" })
  await send('Page.navigate', { url: `${appUrl}/` })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'initial editor')

  console.log('\n[1] autosave after the debounce interval')
  const base = `autosave-${Date.now()}-base`
  await replaceDoc(base)
  await waitFor(() => storedHas(base), 'debounced autosave')
  assert((await getDoc()) === base, 'document content stays identical after auto-save')
  assert((await evaluate(`document.body.innerText.includes('已保存到本地')`)), 'save status changes to saved')

  console.log('\n[2] reload before debounce must flush via pagehide')
  const quick = `quick-reload-${Date.now()}`
  await evaluate(`window.__reliabilityReload = 1`)
  const early = await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(quick)} }, selection: { anchor: 0 } }); const w = JSON.parse(localStorage.getItem('mdp_workspace_v1') || 'null'); return Boolean(w && w.documents.some((d) => d.content.includes(${JSON.stringify(quick)}))); })()`)
  await send('Page.reload')
  await waitFor(() => evaluate(`window.__reliabilityReload === undefined && Boolean(document.querySelector('.cm-content'))`), 'page reloaded')
  await waitFor(async () => (await getDoc()) === quick, 'quick content after reload')
  assert(early === false, 'content was not yet saved by the 400ms debounce before reload')
  assert((await getDoc()) === quick, 'pagehide flush saves pending edits before reload')

  console.log('\n[3] navigation away before debounce must flush')
  const away = `navigate-away-${Date.now()}`
  await evaluate(`window.__reliabilityNav = 1`)
  await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(away)} }, selection: { anchor: 0 } }); })()`)
  await send('Page.navigate', { url: 'about:blank' })
  await waitFor(() => evaluate(`location.href === 'about:blank'`), 'left the app')
  await sleep(200)
  await send('Page.navigate', { url: `${appUrl}/` })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'back to app')
  await waitFor(async () => (await getDoc()) === away, 'quick content after navigation')
  assert((await getDoc()) === away, 'pending edits are flushed when navigating away')

  console.log('\n[4] quota failure preserves memory content and recovers')
  const beforeQuota = await readStorage()
  await evaluate(`window.__origSetItem = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === 'mdp_workspace_v1') throw new DOMException('quota', 'QuotaExceededError'); return window.__origSetItem.call(this, key, value) }`)
  await replaceDoc('quota-document')
  await sleep(700)
  const quotaUi = await evaluate(`document.body.innerText`)
  assert(quotaUi.includes(zh.editor.autosave.quotaError), 'quota failure shows the localized warning')
  assert((await getDoc()) === 'quota-document', 'content remains in memory after a save failure')
  assert((await readStorage()) === beforeQuota, 'failed save does not corrupt the previous stored workspace')
  await evaluate(`Storage.prototype.setItem = window.__origSetItem`)
  await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); })()`)
  await send('Input.insertText', { text: '!' })
  await waitFor(() => storedHas('quota-document!'), 'recovery save')
  await waitFor(async () => !(await evaluate(`document.body.innerText`)).includes(zh.editor.autosave.quotaError), 'error cleared after recovery')
  assert(true, 'saving recovers after storage becomes writable again')

  console.log('\n[5] a large (1 MB) document persists across reload')
  const big = 'HEAD-' + '0123456789abcdef'.repeat(62500) + '-TAIL'
  await replaceDoc(big)
  await waitFor(() => exactStored(big.length), 'large document auto-save', 30000)
  assert((await getDoc()).length === big.length, 'large document is intact in the editor before reload')
  await evaluate(`window.__reliabilityReload = 1`)
  await send('Page.reload')
  await waitFor(() => evaluate(`window.__reliabilityReload === undefined && Boolean(document.querySelector('.cm-content'))`), 'reload after large document', 30000)
  await waitFor(async () => (await getDoc()).length === big.length, 'large document after reload', 30000)
  assert((await getDoc()).endsWith('-TAIL'), 'large document content survives reload')
  assert((await getDoc()).startsWith('HEAD-'), 'large document prefix survives reload')
  // Simulate enough quota for an in-place update but not a second draft.
  const savedOnExit = await evaluate(`(() => {
    const original = Storage.prototype.setItem
    let refused = false
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('mdp_workspace_v1:pending:')) {
        refused = true
        throw new DOMException('quota', 'QuotaExceededError')
      }
      return original.call(this, key, value)
    }
    try {
      const v = document.querySelector('.cm-content').cmView.view
      v.dispatch({ changes: { from: v.state.doc.length, insert: '!' } })
      window.dispatchEvent(new PageTransitionEvent('pagehide'))
      const w = JSON.parse(localStorage.getItem('mdp_workspace_v1'))
      return (refused || !navigator.locks) && w.documents.some(d => d.content.endsWith('-TAIL!'))
    } finally { Storage.prototype.setItem = original }
  })()`)
  assert(savedOnExit, 'pagehide preserves the last edit when a second large draft exceeds quota')


  console.log('\n[6] corrupted workspace falls back without crashing')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (localStorage.getItem('__reliabilityCorruptNext') === '1') { localStorage.setItem('mdp_workspace_v1', '{broken-json'); localStorage.removeItem('__reliabilityCorruptNext'); } } catch (e) {}" })
  await evaluate(`localStorage.setItem('__reliabilityCorruptNext', '1')`)
  await evaluate(`window.__reliabilityReload = 1`)
  await send('Page.reload')
  await waitFor(() => evaluate(`window.__reliabilityReload === undefined && Boolean(document.querySelector('.cm-content'))`), 'reload after corrupt data')
  const recoveredSample = await getDoc()
  assert(recoveredSample.includes('## 从家门口出发'), 'invalid stored JSON falls back to a fresh sample document')
  assert(recoveredSample.length < 10000, 'recovered document is the sample, not the corrupted megabyte document')
  assert(problems.length === 0, 'corruption handling produces no console errors')

  console.log('\n[7] data survives a full browser restart')
  const restart = `restart-${Date.now()}-persisted`
  await replaceDoc(restart)
  await waitFor(() => storedHas(restart), 'autosave before restart')
  await sleep(150)
  const exited = new Promise((resolve) => chrome.once('exit', resolve))
  await send('Browser.close').catch(() => {})
  await Promise.race([exited, sleep(4000)])
  if (chrome.exitCode === null) chrome.kill('SIGKILL')
  await sleep(600)

  chrome = launchChrome(port + 1)
  conn = await connect(port + 1)
  ws = conn.ws; send = conn.send; evaluate = conn.evaluate
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh') } catch (e) {}" })
  await send('Page.navigate', { url: `${appUrl}/` })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after restart')
  await waitFor(async () => (await getDoc()) === restart, 'content after browser restart')
  assert((await getDoc()) === restart, 'local data survives a full Chrome restart')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL RELIABILITY AND DURABILITY CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  try { chrome.kill('SIGTERM') } catch {}
  await sleep(300)
  try { fs.rmSync(profileDir, { recursive: true, force: true }) } catch {}
}

async function exactStored(length) {
  return evaluate(`(() => { try { const w = JSON.parse(localStorage.getItem('mdp_workspace_v1') || 'null'); return Boolean(w && w.documents && w.documents.some((d) => d.content.length === ${length})); } catch { return false; } })()`)
}
