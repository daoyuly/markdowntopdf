import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.CDP_PORT || 9274)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-mindmap-fold-'))
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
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
    else if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 400))
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value }
  const waitFor = async (check, message, timeout = 30000) => { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(120) } throw new Error('TIMEOUT: ' + message) }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }
  const getDoc = () => evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  const setDoc = async (text) => { await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: 0 } }); })()`); await waitFor(async () => (await getDoc()) === text, 'set doc') }
  const clickTab = async (label) => { const ok = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true })()`); if (!ok) throw new Error('tab not found: ' + label) }
  const nodeTexts = () => evaluate(`Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).map((n) => n.textContent.trim())`)
  const clickFoldCircle = async (label) => {
    const ok = await evaluate(`(() => {
      const node = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).find((candidate) => candidate.textContent.trim() === ${JSON.stringify(label)})
      const circle = node?.querySelector('circle')
      if (!circle) return false
      circle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
      return true
    })()`)
    if (!ok) throw new Error('fold circle not found: ' + label)
    await sleep(300)
  }

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }) } catch (e) {}" })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor ready')
  const markdown = [
    '# 根主题',
    '',
    '## 二级分支',
    '',
    '### 三级分支',
    '',
    '- 四级条目',
    '  - 五级条目',
    '',
    '## 另一个二级分支',
    '',
    '### 另一个三级分支',
    '',
    '另一个正文',
  ].join('\n')

  console.log('\n[1] The second level is folded by default')
  await setDoc(markdown)
  await clickTab(zh.mindmap.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="mindmap-view"] .markmap-node'))`), 'mindmap rendered')
  const nodes = await nodeTexts()
  assert(nodes.length === 3, 'only the root and second-level nodes are visible initially')
  assert(nodes.includes('根主题') && nodes.includes('二级分支') && nodes.includes('另一个二级分支'), 'the root and both second-level branches are visible')
  assert(!nodes.includes('三级分支') && !nodes.includes('四级条目') && !nodes.includes('五级条目'), 'descendants of a second-level node are hidden by default')
  const foldedState = await evaluate(`(() => {
    const node = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).find((candidate) => candidate.textContent.trim() === '二级分支')
    const root = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).find((candidate) => candidate.textContent.trim() === '根主题')
    return {
      depth: node?.__data__?.state?.depth,
      folded: node?.__data__?.payload?.fold === 1 && node.classList.contains('markmap-fold'),
      rootFolded: Boolean(root?.classList.contains('markmap-fold')),
    }
  })()`)
  assert(foldedState.depth === 2, 'the folded branch is at the second level, not the third')
  assert(foldedState.folded === true, 'the second-level node carries the folded state')
  assert(foldedState.rootFolded === false, 'the root stays expanded by default')

  console.log('\n[2] Clicking the fold circle reveals the next level')
  await clickFoldCircle('二级分支')
  await waitFor(() => evaluate(`Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).some((node) => node.textContent.trim() === '三级分支')`), 'third-level node appears')
  let expandedNodes = await nodeTexts()
  assert(expandedNodes.includes('三级分支'), 'expanding a second-level branch reveals its third-level child')
  assert(!expandedNodes.includes('四级条目'), 'deeper descendants stay folded until their own branch is expanded')
  assert(await evaluate(`(() => { const node = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).find((candidate) => candidate.textContent.trim() === '二级分支'); return !node?.classList.contains('markmap-fold') })()`), 'the clicked branch is no longer folded')

  await clickFoldCircle('三级分支')
  await waitFor(() => evaluate(`Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).some((node) => node.textContent.trim() === '四级条目')`), 'fourth-level node appears')
  expandedNodes = await nodeTexts()
  assert(expandedNodes.includes('四级条目'), 'the third-level branch expands normally too')
  assert(!expandedNodes.includes('五级条目'), 'the fifth level stays folded until the fourth-level branch is expanded')
  await clickFoldCircle('四级条目')
  await waitFor(() => evaluate(`Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).some((node) => node.textContent.trim() === '五级条目')`), 'fifth-level node appears')
  await clickFoldCircle('另一个二级分支')
  await waitFor(() => evaluate(`Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).some((node) => node.textContent.trim() === '另一个三级分支')`), 'other second-level branch expands')
  expandedNodes = await nodeTexts()
  assert(expandedNodes.includes('五级条目'), 'the fourth-level branch expands normally too')
  assert(expandedNodes.length === 7, 'expanding reveals all seven mindmap nodes')

  console.log('\n[3] Re-entering the view restores the default second-level fold')
  await clickTab(zh.editor.editor)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after mindmap')
  await clickTab(zh.mindmap.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="mindmap-view"] .markmap-node'))`), 'mindmap rebuilt')
  const rebuiltNodes = await nodeTexts()
  assert(rebuiltNodes.length === 3, 'recreated mindmap returns to the same default fold')
  assert(!rebuiltNodes.includes('三级分支'), 'deeper nodes are hidden again after re-entering the mindmap')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL MINDMAP FOLD CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
