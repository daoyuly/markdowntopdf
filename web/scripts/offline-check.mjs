import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.CDP_PORT || 9260)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-offline-'))
const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-offline-pdf-'))
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const chrome = spawn(process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,1000', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore'] })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const problems = []
let ws
const responses = []
let offline = false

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
    else if (m.method === 'Network.responseReceived') responses.push({ url: m.params.response.url, fromServiceWorker: m.params.response.fromServiceWorker === true, status: m.params.response.status })
    else if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 400))
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value }
  const waitFor = async (check, message, timeout = 30000) => { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(150) } throw new Error('TIMEOUT: ' + message) }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }
  const getDoc = () => evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  const setDoc = async (text) => { await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: 0 } }); })()`); await waitFor(async () => (await getDoc()) === text, 'set doc') }
  const clickText = async (text) => { const ok = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true })()`); if (!ok) throw new Error('button not found: ' + text) }
  const setOffline = async (value) => {
    offline = value
    await send('Network.emulateNetworkConditions', {
      offline: value, latency: 0, downloadThroughput: value ? 0 : -1, uploadThroughput: value ? 0 : -1,
      connectionType: value ? 'none' : 'wifi',
    })
    await evaluate(`window.dispatchEvent(new Event(${JSON.stringify(value ? 'offline' : 'online')}))`)
    await waitFor(() => evaluate(`navigator.onLine === ${!value}`), 'navigator.onLine ' + value, 10000)
  }

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh') } catch (e) {}" })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor online')

  console.log('\n[1] service worker installs and precaches the app')
  await waitFor(() => evaluate(`(async () => { if (!('serviceWorker' in navigator)) return false; const r = await navigator.serviceWorker.ready; return Boolean(r.active) && Boolean(navigator.serviceWorker.controller); })()`), 'service worker ready and controlling', 180000)
  assert(await evaluate(`Boolean(navigator.serviceWorker.controller)`), 'service worker is controlling the page')
  const offlineManifest = await evaluate(`fetch('/offline-manifest.json').then((r) => r.json())`)
  assert(offlineManifest.version && offlineManifest.urls > 300, 'offline manifest exists with a build version')
  await waitFor(() => evaluate(`(async () => { const keys = await caches.keys(); const name = keys.find((k) => k.startsWith('mdp-offline-')); if (!name) return false; const c = await caches.open(name); return (await c.keys()).length >= ${offlineManifest.urls}; })()`), 'precache complete', 180000)
  const cacheInfo = await evaluate(`(async () => { const keys = await caches.keys(); const name = keys.find((k) => k.startsWith('mdp-offline-')); const c = await caches.open(name); const reqs = await c.keys(); return { name, count: reqs.length, hasIndex: reqs.some((r) => new URL(r.url).pathname === '/index.html'), hasEditor: reqs.some((r) => new URL(r.url).pathname.includes('/Editor-')), hasFont: reqs.some((r) => new URL(r.url).pathname.includes('SourceHanSansSC-Regular-Common.ttf')) }; })()`)
  console.log('  cache:', cacheInfo)
  assert(cacheInfo.count >= offlineManifest.urls, 'all precache URLs are in Cache Storage')
  assert(cacheInfo.hasIndex && cacheInfo.hasEditor && cacheInfo.hasFont, 'shell, editor chunk and common PDF font are cached')

  console.log('\n[2] manifest is installable metadata')
  const manifestInfo = await evaluate(`fetch('/manifest.webmanifest').then((r) => r.json())`)
  assert(manifestInfo.name && manifestInfo.start_url === '/' && manifestInfo.icons?.length === 2, 'web app manifest has name, start URL and icons')
  assert(await evaluate(`Boolean(document.querySelector('link[rel="manifest"]'))`), 'manifest link is in the document head')
  const installability = await send('Page.getInstallabilityErrors').catch(() => null)
  console.log('  installability errors:', installability?.installabilityErrors ?? 'n/a')

  console.log('\n[3] go offline and reload the app from Cache Storage')
  await evaluate(`window.__mdpBeforeOfflineReload = true`)
  const before = responses.length
  await setOffline(true)
  assert(await evaluate(`document.querySelector('[data-testid="offline-banner"]')?.textContent.includes('当前离线') === true`), 'offline banner appears')
  await send('Page.reload')
  await waitFor(() => evaluate(`document.querySelector('.cm-content') !== null`), 'editor after offline reload', 60000)
  await waitFor(() => evaluate(`document.getElementById('boot-screen') === null`), 'boot screen removed offline')
  assert((await evaluate(`navigator.onLine`)) === false, 'browser is offline after reload')
  assert(await evaluate(`Boolean(navigator.serviceWorker.controller)`), 'service worker still controls the offline page')
  assert(responses.slice(before).some((r) => r.fromServiceWorker), 'offline page resources were served by the service worker')
  assert(await evaluate(`document.querySelector('[data-testid="offline-banner"]')?.textContent.includes('当前离线') === true`), 'offline banner remains after offline reload')

  console.log('\n[4] default sample preview renders offline (KaTeX + Mermaid)')
  await clickText(zh.editor.preview)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.katex'))`), 'katex rendered offline', 30000)
  await waitFor(() => evaluate(`document.querySelector('[data-mermaid-state="loaded"] svg') !== null`), 'mermaid rendered offline', 60000)
  assert(true, 'KaTeX and Mermaid render offline from precached chunks')
  await clickText(zh.editor.editor)

  console.log('\n[5] editing works offline and content stays in localStorage')
  await setDoc('# Offline\n\n离线编辑测试。')
  await sleep(700)
  assert((await evaluate(`JSON.parse(localStorage.getItem('mdp_workspace_v1') || 'null') && JSON.stringify(JSON.parse(localStorage.getItem('mdp_workspace_v1'))).includes('离线编辑测试')`)) === true, 'offline edits are auto-saved locally')

  console.log('\n[6] PDF export works offline')
  try { await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir }) } catch { await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir }) }
  await clickText(zh.editor.downloadPdf)
  let pdfFile = null
  for (let i = 0; i < 240; i += 1) { const files = fs.readdirSync(downloadDir).filter((name) => name.endsWith('.pdf')); if (files.length) { pdfFile = path.join(downloadDir, files[0]); if (fs.statSync(pdfFile).size > 1000) break } await sleep(250) }
  assert(Boolean(pdfFile), 'PDF downloads while offline')
  const pdfInfo = execFileSync('pdfinfo', [pdfFile], { encoding: 'utf8' })
  console.log('  ' + pdfInfo.split('\n').filter((l) => /Pages|Page size/.test(l)).join(' | '))
  assert(/Pages:\s+[1-9]/.test(pdfInfo), 'offline-generated PDF is a valid PDF')
  assert(execFileSync('pdftotext', [pdfFile, '-'], { encoding: 'utf8' }).includes('离线编辑测试'), 'offline PDF contains the document text')

  console.log('\n[7] client-side routing works offline')
  await send('Page.navigate', { url: appUrl + '/help' })
  await waitFor(() => evaluate(`document.body.innerText.includes('快速开始')`), 'help page offline', 30000)
  assert(true, '/help loads offline through the app shell')
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'back to editor offline', 30000)
  assert((await getDoc()).includes('离线编辑测试'), 'offline navigation preserves the saved document')

  console.log('\n[8] reconnect')
  await setOffline(false)
  await waitFor(() => evaluate(`!document.querySelector('[data-testid="offline-banner"]')`), 'offline banner hides online')
  assert(await evaluate(`navigator.onLine === true`), 'online event hides the offline banner')
  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL OFFLINE CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
  fs.rmSync(downloadDir, { recursive: true, force: true })
}
