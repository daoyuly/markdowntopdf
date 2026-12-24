import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const port = Number(process.env.CDP_PORT || 9276)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-language-default-'))
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fr = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/fr.json'), 'utf8'))
const ja = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/ja.json'), 'utf8'))
const es = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/es.json'), 'utf8'))
const de = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/de.json'), 'utf8'))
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
  const waitFor = async (check, message, timeout = 30000) => { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(100) } throw new Error('TIMEOUT: ' + message) }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }
  const waitApp = async () => waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'app ready')
  const storedLanguage = () => evaluate(`localStorage.getItem('i18nextLng')`)
  const pageLanguage = () => evaluate(`document.documentElement.lang`)
  const setSystemLocale = (locale) => evaluate(`sessionStorage.setItem('mdpTestLocale', ${JSON.stringify(locale)})`)
  const reload = async () => {
    await evaluate(`window.__mdpBeforeReload = 1`)
    await send('Page.reload')
    await waitFor(() => evaluate(`window.__mdpBeforeReload === undefined`), 'new document loaded')
    await waitApp()
  }

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try {
    Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' });
    const locale = () => sessionStorage.getItem('mdpTestLocale') || 'ja-JP';
    Object.defineProperty(Navigator.prototype, 'language', { configurable: true, get: locale });
    Object.defineProperty(Navigator.prototype, 'languages', { configurable: true, get: () => [locale(), locale().split('-')[0]] });
  } catch (e) {}` })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitApp()
  await waitFor(async () => (await pageLanguage()) === 'ja-JP', 'Japanese system default')
  assert(await evaluate(`document.body.innerText.includes(${JSON.stringify(ja.editor.preview)})`), 'fresh visit without a saved language uses the system language (Japanese)')
  assert((await storedLanguage()) === null, 'auto-detected language is not written to localStorage')

  console.log('\n[1] changing the system language while no explicit choice exists')
  await setSystemLocale('fr-FR')
  await reload()
  await waitFor(async () => (await pageLanguage()) === 'fr-FR', 'French system language after reload')
  assert(await evaluate(`document.body.innerText.includes(${JSON.stringify(fr.editor.preview)})`), 'reload follows the new system language (French)')
  assert((await storedLanguage()) === null, 'system-following reload still does not persist an auto-detected language')

  console.log('\n[2] an explicit language choice is persisted')
  await evaluate(`document.querySelector('.shanye-more > button').click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.language-switcher-button'))`), 'open settings')
  await evaluate(`document.querySelector('button[aria-haspopup="listbox"]').click()`)
  await waitFor(() => evaluate(`document.querySelectorAll('[role="option"]').length > 0`), 'language menu opens')
  assert(await evaluate(`Array.from(document.querySelectorAll('[role="option"]')).some((b) => b.textContent.trim().includes('Español'))`), 'language menu exposes Spanish')
  await evaluate(`Array.from(document.querySelectorAll('[role="option"]')).find((b) => b.textContent.trim().includes('Español')).click()`)
  await waitFor(async () => (await pageLanguage()) === 'es-ES', 'Spanish selected')
  assert(await evaluate(`document.body.innerText.includes(${JSON.stringify(es.editor.preview)})`), 'manual switch changes the UI to Spanish')
  assert((await storedLanguage()) === 'es', 'manual switch stores i18nextLng explicitly')
  await setSystemLocale('de-DE')
  await reload()
  await waitFor(async () => (await pageLanguage()) === 'es-ES', 'explicit Spanish persists over German system')
  assert((await storedLanguage()) === 'es', 'explicit choice remains stored after reload')

  console.log('\n[3] clearing the explicit choice returns to the system language')
  await evaluate(`localStorage.removeItem('i18nextLng')`)
  await reload()
  await waitFor(async () => (await pageLanguage()) === 'de-DE', 'German system language after clearing choice')
  assert(await evaluate(`document.body.innerText.includes(${JSON.stringify(de.editor.preview)})`), 'without an explicit choice the new system language (German) is used')
  assert((await storedLanguage()) === null, 'system detection again leaves localStorage unset')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL LANGUAGE DEFAULT CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
