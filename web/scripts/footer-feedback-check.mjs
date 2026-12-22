import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const feedbackHref = 'https://daoyuly.cn/2026/%E8%8A%A6%E8%8B%87%E4%B9%8B%E6%80%9D(2026-12-21)-%E8%83%BD%E8%AE%A9%E4%BD%A0%E7%8B%AC%E7%AB%8B%E6%80%9D%E8%80%83%E7%9A%84%E9%A2%86%E5%9C%B0/'
const feedbackLabel = '问题反馈-盗愚斎'
const port = Number(process.env.CDP_PORT || 9277)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-footer-feedback-'))
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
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
  const routeReady = (route) => waitFor(() => evaluate(`document.readyState === 'complete' && Boolean(document.querySelector('footer'))`), 'footer at ' + route)
  const feedbackInfo = () => evaluate(`(() => {
    const link = [...document.querySelectorAll('footer a')].find((a) => a.textContent.trim() === ${JSON.stringify(feedbackLabel)});
    if (!link) return null;
    return {
      href: link.getAttribute('href'),
      target: link.getAttribute('target'),
      rel: link.getAttribute('rel'),
      text: link.textContent.trim(),
      inFooter: Boolean(link.closest('footer')),
      allFooterLinks: [...document.querySelectorAll('footer a')].map((a) => a.textContent.trim()),
    };
  })()`)

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (e) {}" })
  await send('Page.navigate', { url: appUrl + '/' })
  await routeReady('/')

  console.log('\n[1] new feedback link is in the shared footer')
  let info = await feedbackInfo()
  assert(Boolean(info), 'footer contains the feedback link')
  assert(info.inFooter, 'feedback link is inside the footer element')
  assert(info.href === feedbackHref, 'feedback link uses the exact requested URL')
  assert(info.target === '_blank', 'feedback link opens in a new tab')
  assert(info.rel.split(/\s+/).includes('noopener') && info.rel.split(/\s+/).includes('noreferrer'), 'feedback link has noopener noreferrer protection')
  assert(info.text === feedbackLabel, 'feedback link uses the exact requested label')
  assert(info.allFooterLinks.filter((label) => label === feedbackLabel).length === 1, 'feedback link appears exactly once per footer')
  assert(info.allFooterLinks.includes('帮助') && info.allFooterLinks.includes('隐私政策'), 'existing footer links are still present')
  await send('Page.captureScreenshot').then((r) => fs.writeFileSync(path.join(os.tmpdir(), 'mdp-footer-feedback.png'), Buffer.from(r.data, 'base64'))).catch(() => {})

  console.log('\n[2] shared footer everywhere')
  for (const route of ['/help', '/terms', '/privacy', '/login', '/register']) {
    await send('Page.navigate', { url: appUrl + route })
    await routeReady(route)
    info = await feedbackInfo()
    assert(Boolean(info) && info.href === feedbackHref, 'feedback link present on ' + route)
  }

  console.log('\n[3] footer remains usable at phone width')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenWidth: 390, screenHeight: 844 })
  await send('Page.navigate', { url: appUrl + '/' })
  await routeReady('/')
  await sleep(200)
  const mobile = await evaluate(`({ width: document.documentElement.scrollWidth, viewport: innerWidth, found: [...document.querySelectorAll('footer a')].some((a) => a.textContent.trim() === ${JSON.stringify(feedbackLabel)}) })`)
  assert(mobile.found, 'feedback link is present at 390px')
  assert(mobile.width <= mobile.viewport + 1, 'feedback link does not cause horizontal overflow at 390px')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL FOOTER FEEDBACK CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
