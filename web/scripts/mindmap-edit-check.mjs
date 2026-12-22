import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const port = Number(process.env.CDP_PORT || 9273)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-mindmap-edit-'))
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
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
    else if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 500))
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value }
  const waitFor = async (check, message, timeout = 30000) => { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(100) } throw new Error('TIMEOUT: ' + message) }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }

  const getDoc = () => evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  const setDoc = async (text) => {
    await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(text)} } }); })()`)
    await waitFor(async () => (await getDoc()) === text, 'document content set')
  }
  const clickText = async (label) => {
    const ok = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true })()`)
    if (!ok) throw new Error('button not found: ' + label)
  }
  const tabAndWaitEditor = async () => { await clickText(zh.editor.editor); await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor') }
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
  const tabAndWaitMindmap = async (expand = true) => {
    await clickText(zh.mindmap.title)
    await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="mindmap-view"] .markmap-node'))`), 'mindmap')
    if (expand) await expandFoldedNodes()
  }
  const nodeTexts = () => evaluate(`Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).map((n) => n.textContent.trim())`)
  const nodeExists = (text) => evaluate(`Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).some((n) => n.textContent.trim() === ${JSON.stringify(text)})`)
  const clickNode = async (text) => {
    const ok = await evaluate(`(() => { const g = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).find((n) => n.textContent.trim() === ${JSON.stringify(text)}); if (!g) return false; g.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); return true })()`)
    if (!ok) throw new Error('node not found: ' + text)
    await sleep(200)
  }
  const dblclickNode = async (text) => {
    const ok = await evaluate(`(() => { const g = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).find((n) => n.textContent.trim() === ${JSON.stringify(text)}); if (!g) return false; const t = g.querySelector('foreignObject') || g; t.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window })); return true })()`)
    if (!ok) throw new Error('node not found for dblclick: ' + text)
  }
  const dialogOpen = () => evaluate(`Boolean(document.querySelector('#mindmap-node-content'))`)
  const dialogValue = () => evaluate(`document.querySelector('#mindmap-node-content').value`)
  const setDialogValue = async (value) => {
    await evaluate(`(() => { const el = document.querySelector('#mindmap-node-content'); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`)
    await sleep(60)
  }
  const saveDialog = async () => { await evaluate(`document.querySelector('[role="dialog"] button[type="submit"]').click()`); await waitFor(async () => !(await dialogOpen()), 'dialog closed after save') }
  const actionButton = (label) => evaluate(`(() => { const b = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] button')).find((x) => x.textContent.trim() === ${JSON.stringify(label)}); return b ? { disabled: b.disabled, title: b.title } : null })()`)

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (e) {}" })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor ready')
  await sleep(300)

  let doc = '# 项目计划\n\n## 需求\n\n- 用户调研\n  - 访谈记录\n- **竞品**分析\n\n## 设计\n\n- 原型设计\n'
  await setDoc(doc)
  await tabAndWaitMindmap(false)
  await sleep(500)
  assert(await evaluate(`(() => { const s = document.querySelector('[data-testid="mindmap-svg"]').getBoundingClientRect(); return Array.from(document.querySelectorAll('.markmap-node')).every((n) => { const r = n.getBoundingClientRect(); return r.left >= s.left - 1 && r.right <= s.right + 1 && r.top >= s.top - 1 && r.bottom <= s.bottom + 1; }); })()`), 'auto-fit keeps the entire initial mindmap inside the canvas')
  let nodes = await nodeTexts()
  assert(nodes.length === 6 && nodes.includes('需求') && nodes.includes('竞品分析'), 'mindmap initially folds deeper branches')
  assert(!nodes.includes('访谈记录'), 'the fourth-level child is hidden by the default third-level fold')
  assert(
    await evaluate(`(() => { const node = Array.from(document.querySelectorAll('[data-testid="mindmap-view"] .markmap-node')).find((candidate) => candidate.textContent.trim() === '用户调研'); return Boolean(node?.classList.contains('markmap-fold') && node.__data__?.payload?.fold === 1) })()`),
    'the third-level branch 用户调研 is folded by default'
  )
  await expandFoldedNodes()
  await waitFor(() => nodeExists('访谈记录'), 'expanded branch shows its nested child')
  nodes = await nodeTexts()
  assert(nodes.length === 7 && nodes.includes('用户调研') && nodes.includes('访谈记录'), 'expanding the folded branch reveals all seven heading/list nodes')

  console.log('\n[1] selection state and edit dialog')
  await clickNode('项目计划')
  assert((await actionButton(zh.mindmap.deleteNode)).disabled === true, 'delete is disabled for the root node')
  let state = await actionButton(zh.mindmap.editNode)
  assert(state.disabled === false, 'edit is enabled for the selected root heading')
  await clickNode('需求')
  assert((await actionButton(zh.mindmap.editNode)).disabled === false, 'headings can be selected for editing')
  assert((await evaluate(`document.querySelectorAll('.markmap-highlight rect').length`)) > 0, 'selected node is highlighted')
  await send('Page.captureScreenshot').then((r) => fs.writeFileSync(path.join(os.tmpdir(), 'mdp-mindmap-edit-selected.png'), Buffer.from(r.data, 'base64'))).catch(() => {})
  await clickText(zh.mindmap.editNode)
  await waitFor(dialogOpen, 'edit dialog opens')
  assert((await dialogValue()) === '需求', 'edit dialog contains the raw heading text')
  await send('Page.captureScreenshot').then((r) => fs.writeFileSync(path.join(os.tmpdir(), 'mdp-mindmap-edit-dialog.png'), Buffer.from(r.data, 'base64'))).catch(() => {})
  await setDialogValue('核心需求')
  await saveDialog()
  await waitFor(() => nodeExists('核心需求'), 'renamed node appears')
  assert((await nodeTexts()).includes('核心需求') && !(await nodeTexts()).includes('需求'), 'renamed heading replaces the old label in the mindmap')
  assert((await actionButton(zh.mindmap.editNode)).disabled === true, 'selection clears after a writeback')
  await tabAndWaitEditor()
  doc = await getDoc()
  assert(doc.includes('## 核心需求') && !doc.includes('## 需求'), 'heading edit is written back to the Markdown document')

  console.log('\n[2] double-click editing and inline Markdown preservation')
  await tabAndWaitMindmap()
  await dblclickNode('竞品分析')
  await waitFor(dialogOpen, 'double-click opens edit dialog')
  assert((await dialogValue()) === '**竞品**分析', 'edit prefill keeps inline Markdown source')
  await setDialogValue('**竞品**对标')
  await saveDialog()
  await waitFor(() => nodeExists('竞品对标'), 'edited inline node appears')
  await tabAndWaitEditor()
  doc = await getDoc()
  assert(doc.includes('- **竞品**对标') && !doc.includes('**竞品**分析'), 'inline Markdown markup is preserved in writeback')

  console.log('\n[3] add child and list item writeback')
  await tabAndWaitMindmap()
  await clickNode('核心需求')
  await clickText(zh.mindmap.addChild)
  await waitFor(dialogOpen, 'add child dialog opens')
  assert((await dialogValue()) === '', 'add child dialog starts empty')
  assert((await evaluate(`document.querySelector('[role="dialog"] button[type="submit"]').disabled`)) === true, 'empty child text cannot be saved')
  await setDialogValue('新增条目')
  assert((await evaluate(`document.querySelector('[role="dialog"] button[type="submit"]').disabled`)) === false, 'non-empty child text can be saved')
  await saveDialog()
  await waitFor(() => nodeExists('新增条目'), 'new child appears')
  await expandFoldedNodes()
  nodes = await nodeTexts()
  assert(nodes.length === 8 && nodes.includes('用户调研') && nodes.includes('竞品对标'), 'adding a child keeps every existing mindmap node')
  await tabAndWaitEditor()
  doc = await getDoc()
  assert(doc.includes('- 新增条目') && doc.includes('- **竞品**对标'), 'child is written back as a Markdown list item')
  assert(doc.includes('## 核心需求\n\n- 用户调研'), 'the surrounding document structure is preserved')

  console.log('\n[4] list item rename and nested child')
  await tabAndWaitMindmap()
  await clickNode('用户调研')
  await clickText(zh.mindmap.editNode)
  await waitFor(dialogOpen, 'list edit dialog opens')
  await setDialogValue('用户访谈')
  await saveDialog()
  await waitFor(() => nodeExists('用户访谈'), 'list item rename appears')
  await tabAndWaitEditor()
  doc = await getDoc()
  assert(doc.includes('- 用户访谈\n  - 访谈记录'), 'list item rename keeps its nested child and marker')
  await tabAndWaitMindmap()
  await clickNode('用户访谈')
  await clickText(zh.mindmap.addChild)
  await waitFor(dialogOpen, 'add nested child dialog opens')
  await setDialogValue('访谈补充')
  await saveDialog()
  await waitFor(async () => !(await nodeExists('访谈记录')), 'rebuilt map applies the default fold')
  await waitFor(() => nodeExists('用户访谈'), 'rebuilt map shows the parent branch')
  await expandFoldedNodes()
  await waitFor(() => nodeExists('访谈补充'), 'nested child appears')
  await tabAndWaitEditor()
  doc = await getDoc()
  assert(doc.includes('- 用户访谈\n  - 访谈记录\n  - 访谈补充'), 'nested child gets the correct list indentation')

  console.log('\n[5] delete node and subtree')
  await tabAndWaitMindmap()
  await evaluate(`window.confirm = () => true`)
  await clickNode('访谈记录')
  await clickText(zh.mindmap.deleteNode)
  await waitFor(async () => !(await nodeExists('访谈记录')), 'deleted leaf disappears')
  await waitFor(() => nodeExists('用户访谈'), 'parent branch is present after deletion')
  await expandFoldedNodes()
  assert((await nodeTexts()).includes('访谈补充'), 'deleting a leaf keeps its sibling')
  await tabAndWaitEditor()
  doc = await getDoc()
  assert(!doc.includes('访谈记录') && doc.includes('访谈补充'), 'leaf deletion is written back')
  await tabAndWaitMindmap()
  await clickNode('设计')
  await clickText(zh.mindmap.deleteNode)
  await waitFor(async () => !(await nodeExists('设计')), 'deleted heading disappears')
  assert(!(await nodeTexts()).includes('原型设计'), 'deleting a heading removes its whole subtree from the mindmap')
  await tabAndWaitEditor()
  doc = await getDoc()
  assert(!doc.includes('## 设计') && !doc.includes('原型设计'), 'heading deletion removes its entire source section')
  assert(doc.includes('# 项目计划') && doc.includes('## 核心需求'), 'unrelated headings survive deletion')

  console.log('\n[6] cancel/escape and unsupported node types')
  await tabAndWaitMindmap()
  const beforeCancel = doc
  await clickNode('核心需求')
  await clickText(zh.mindmap.editNode)
  await waitFor(dialogOpen, 'cancel dialog opens')
  await setDialogValue('不应保存')
  await clickText(zh.mindmap.cancel)
  await waitFor(async () => !(await dialogOpen()), 'cancel closes dialog')
  await tabAndWaitEditor()
  doc = await getDoc()
  assert(doc === beforeCancel && doc.includes('## 核心需求'), 'cancel leaves the document unchanged')
  await tabAndWaitMindmap()
  await clickNode('核心需求')
  await clickText(zh.mindmap.editNode)
  await waitFor(dialogOpen, 'escape test dialog opens')
  await setDialogValue('不应保存 via Escape')
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await waitFor(async () => !(await dialogOpen()), 'Escape closes dialog')
  await tabAndWaitEditor()
  assert((await getDoc()) === beforeCancel, 'Escape closes the dialog without changing the document')
  await setDoc('# 代码与表格\n\n## 代码\n\n```js\nlet a = 1\n```\n\n## 表格\n\n| A | B |\n|---|---|\n| 1 | 2 |\n')
  await tabAndWaitMindmap()
  await evaluate(`(() => { const g = Array.from(document.querySelectorAll('.markmap-node')).find((n) => n.textContent.includes('let a = 1')); if (g) g.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); })()`)
  await sleep(200)
  assert((await actionButton(zh.mindmap.editNode)).disabled === true, 'non-heading/list nodes (code blocks) are not editable')
  await evaluate(`(() => { const g = Array.from(document.querySelectorAll('.markmap-node')).find((n) => n.textContent.includes('let a = 1')); if (g) (g.querySelector('foreignObject') || g).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); })()`)
  await sleep(300)
  assert(!(await dialogOpen()), 'double-clicking a code node does not open an edit dialog')

  console.log('\n[7] add child when a heading already has subheadings')
  await tabAndWaitEditor()
  await setDoc('# 根\n\n## 父\n\n### 已有子标题\n\n正文\n\n## 其他\n')
  await tabAndWaitMindmap()
  await clickNode('父')
  await clickText(zh.mindmap.addChild)
  await waitFor(dialogOpen, 'heading add dialog opens')
  await setDialogValue('新标题')
  await saveDialog()
  await waitFor(() => nodeExists('新标题'), 'new heading child appears')
  await tabAndWaitEditor()
  const headingDoc = await getDoc()
  assert(headingDoc.includes('### 新标题'), 'child of a heading with subheadings is written as a nested heading')
  assert(headingDoc.indexOf('### 新标题') < headingDoc.indexOf('## 其他'), 'new child heading is placed inside its parent section')
  assert(headingDoc.includes('### 已有子标题') && headingDoc.includes('## 其他'), 'existing subheadings survive adding another child')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL MINDMAP EDIT CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
