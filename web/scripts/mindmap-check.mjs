import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.CDP_PORT || 9268)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-mindmap-'))
const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-mindmap-download-'))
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
  const expandFoldedNodes = async () => {
    for (let pass = 0; pass < 20; pass += 1) {
      const clicked = await evaluate(`(() => {
        const node = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node.markmap-fold')).find((candidate) => candidate.__data__?.children?.length)
        const circle = node?.querySelector('circle')
        if (!circle) return false
        circle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
        return true
      })()`)
      if (!clicked) return
      await sleep(260)
    }
    throw new Error('mindmap did not expand all folded branches')
  }

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }) } catch (e) {}" })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor ready')
  const resourcesBefore = await evaluate(`performance.getEntriesByType('resource').map((r) => r.name)`)

  console.log('\n[1] mindmap tab lazily loads and derives hierarchy from Markdown')
  const markdown = '# 产品规划\n\n## 需求\n- 用户调研\n- 竞品分析\n\n## 设计\n- 原型设计\n\n## 开发\n- 前端\n- 后端\n'
  await setDoc(markdown)
  await clickTab(zh.mindmap.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="mindmap-view"] .markmap-node'))`), 'mindmap rendered')
  assert(await evaluate(`document.querySelector('button[aria-pressed="true"]')?.textContent.trim() === ${JSON.stringify(zh.mindmap.title)}`), 'mindmap tab is active')
  let nodes = await nodeTexts()
  assert(nodes.length === 4 && nodes.includes('产品规划') && nodes.includes('需求'), 'the second-level branches start folded')
  assert(!nodes.includes('用户调研') && !nodes.includes('前端'), 'the second-level fold hides its child nodes')
  assert(await evaluate(`(() => { const node = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).find((candidate) => candidate.textContent.trim() === '需求'); return Boolean(node?.classList.contains('markmap-fold') && node.__data__?.state?.depth === 2) })()`), 'a second-level node is folded at depth 2')
  await expandFoldedNodes()
  await waitFor(async () => (await nodeTexts()).length === 9, 'expanded mindmap shows all nodes')
  nodes = await nodeTexts()
  for (const label of ['产品规划', '需求', '用户调研', '竞品分析', '设计', '原型设计', '开发', '前端', '后端']) assert(nodes.includes(label), 'node: ' + label)
  assert(nodes.length === 9, 'the mindmap contains all 9 heading/list nodes')
  assert(await evaluate(`Boolean(document.querySelector('[data-testid="mindmap-svg"]')) && document.querySelector('[data-testid="mindmap-svg"]').getBoundingClientRect().width > 300`), 'mindmap SVG is visible')
  assert(!resourcesBefore.some((u) => u.includes('MindMapView')), 'MindMap chunk is not loaded on the initial page')
  assert((await evaluate(`performance.getEntriesByType('resource').map((r) => r.name)`)).some((u) => u.includes('MindMapView')), 'MindMap chunk loads on demand')
  await send('Page.captureScreenshot').then((r) => fs.writeFileSync(path.join(os.tmpdir(), 'mdp-mindmap-check.png'), Buffer.from(r.data, 'base64'))).catch(() => {})

  console.log('\n[2] markmap interactions and SVG export')
  await clickTab(zh.mindmap.fit)
  await sleep(300)
  try { await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir }) } catch { await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir }) }
  await clickTab(zh.mindmap.downloadSvg)
  let svgFile = null
  for (let i = 0; i < 100; i += 1) { const files = fs.readdirSync(downloadDir).filter((n) => n.endsWith('.svg')); if (files.length) { svgFile = path.join(downloadDir, files[0]); if (fs.statSync(svgFile).size > 1000) break } await sleep(100) }
  assert(Boolean(svgFile), 'SVG download starts')
  const svgText = fs.readFileSync(svgFile, 'utf8')
  assert(svgText.includes('<svg') && svgText.includes('产品规划'), 'downloaded SVG contains the mindmap content')
  assert(svgText.includes('需求') && svgText.includes('用户调研'), 'downloaded SVG includes branch labels')
  console.log('  svg bytes:', fs.statSync(svgFile).size)

  console.log('\n[3] raw HTML is not interpreted in mindmap nodes')
  await clickTab(zh.editor.editor)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after mindmap')
  const unsafe = '# 安全测试\n\n<div><img src=x onerror="window.__mindmapXss=1"></div>\n\n- <script>window.__mindmapXss=2</script>\n- 正常条目\n'
  await setDoc(unsafe)
  await clickTab(zh.mindmap.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="mindmap-view"] .markmap-node'))`), 'unsafe mindmap rendered')
  assert((await evaluate(`window.__mindmapXss`)) === undefined, 'raw HTML/script in Markdown does not execute in the mindmap')
  assert((await evaluate(`document.querySelectorAll('[data-testid="mindmap-view"] img').length`)) === 0, 'raw img tags are not injected into SVG nodes')
  const safeNodes = await nodeTexts()
  assert(safeNodes.includes('安全测试') && safeNodes.includes('正常条目'), 'safe text nodes still render')

  console.log('\n[4] empty document and switching back')
  await clickTab(zh.editor.editor)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after unsafe')
  await setDoc('')
  await clickTab(zh.mindmap.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="mindmap-view"]'))`), 'empty mindmap view')
  assert(await evaluate(`document.querySelector('[data-testid="mindmap-view"]').innerText.includes(${JSON.stringify(zh.markdown.empty)})`), 'empty document shows the empty-state message')
  assert(!(await evaluate(`Boolean(document.querySelector('[data-testid="mindmap-svg"]'))`)), 'empty document does not render an empty SVG')
  assert(await evaluate(`Array.from(document.querySelectorAll('[data-testid="mindmap-view"] button')).filter((b) => b.disabled).length === 5`), 'all mindmap node actions and export controls are disabled without content')
  await clickTab(zh.editor.editor)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after empty mindmap')
  await setDoc('# 新文档\n\n- 一项\n')
  await clickTab(zh.mindmap.title)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="mindmap-view"] .markmap-node'))`), 'mindmap rebuilt')
  assert((await nodeTexts()).includes('新文档') && (await nodeTexts()).includes('一项'), 'editing and regenerating the mindmap works')
  await clickTab(zh.editor.editor)
  await waitFor(async () => (await getDoc()) === '# 新文档\n\n- 一项\n', 'document retained after view switching')
  assert(true, 'switching between editor and mindmap preserves the document')

  console.log('\n[5] rapid view switching does not leak resize callbacks')
  for (let i = 0; i < 10; i += 1) {
    await clickTab(zh.mindmap.title)
    await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="mindmap-view"] .markmap-node'))`), 'rapid mindmap ' + i)
    if (i % 3 === 0) await clickTab(zh.mindmap.fit)
    await sleep([0, 30, 80, 150, 250][i % 5])
    await clickTab(zh.editor.editor)
    await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'rapid editor ' + i)
    await sleep([0, 20, 100][i % 3])
  }
  await sleep(300)
  assert(true, '10 rapid editor/mindmap switches complete cleanly')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL MINDMAP CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
  fs.rmSync(downloadDir, { recursive: true, force: true })
}
