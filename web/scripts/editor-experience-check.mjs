import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = process.argv[2] ?? 'http://127.0.0.1:4173'
const chromePath =
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-ux-'))
const port = Number(process.env.CDP_PORT || 9238)
const chrome = spawn(chromePath, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,1000', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore'] })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
const problems = []
try {
  for (let i = 0; i < 120; i += 1) { try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break } catch {} await sleep(100) }
  const target = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' }).then((r) => r.json())
  ws = new WebSocket(target.webSocketDebuggerUrl)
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
  const waitFor = async (check, message, timeout = 10000) => {
    const start = Date.now()
    while (Date.now() - start < timeout) {
      try { if (await check()) return } catch {}
      await sleep(80)
    }
    throw new Error('TIMEOUT: ' + message)
  }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }
  const key = async (keyName, code, vk, modifiers = 0) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: keyName, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers })
  }
  const getDoc = () => evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  const setDoc = async (text) => {
    await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(text)} }, selection: { anchor: 0 } }); return v.state.doc.toString() })()`)
    await waitFor(async () => (await getDoc()) === text, 'set document content')
  }
  const setCursor = (pos) => evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.focus(); v.dispatch({ selection: { anchor: ${pos} } }); return v.state.selection.main.head })()`)
  const isEditorFocused = () => evaluate(`document.activeElement?.classList.contains('cm-content') === true`)
  const clickText = async (text) => {
    const ok = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.includes(${JSON.stringify(text)})); if (!b) return false; b.click(); return true })()`)
    if (!ok) throw new Error('button not found: ' + text)
  }
  const clickSidebarDoc = async (title) => {
    const ok = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('aside button')).find((x) => x.getAttribute('title') === ${JSON.stringify(title)}); if (!b) return false; b.click(); return true })()`)
    if (!ok) throw new Error('sidebar doc not found: ' + title)
  }
  const clickAt = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
  }

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh') } catch (e) {}" })
  await send('Page.navigate', { url: `${appUrl}/` })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor mounted')
  await waitFor(isEditorFocused, 'editor gets focus after load')

  console.log('\n[1] initial focus and new document focus')
  assert(await isEditorFocused(), 'editor has focus after initial load')
  assert(await evaluate(`document.getElementById('boot-screen') === null`), 'boot screen is removed once the editor is ready')
  await clickText(zh.documents.newDocument)
  await waitFor(async () => (await getDoc()) === '', 'new document is empty')
  await waitFor(isEditorFocused, 'new document focuses editor')
  assert(await isEditorFocused(), 'new empty document focuses the editor')
  const testDocTitle = await evaluate(`document.querySelector('aside [aria-current="true"]')?.getAttribute('title')`)

  console.log('\n[2] typing, undo, redo and Cmd+S')
  await send('Input.insertText', { text: 'alpha' })
  await waitFor(async () => (await getDoc()) === 'alpha', 'typed alpha')
  assert((await getDoc()) === 'alpha', 'typing updates document content')
  await key('z', 'KeyZ', 90, 4)
  await waitFor(async () => (await getDoc()) === '', 'undo removes text')
  assert((await getDoc()) === '', 'Cmd+Z undoes typing')
  await key('z', 'KeyZ', 90, 4 | 8)
  await waitFor(async () => (await getDoc()) === 'alpha', 'redo restores text')
  assert((await getDoc()) === 'alpha', 'Cmd+Shift+Z redoes typing')
  await setCursor(5)
  await send('Input.insertText', { text: '!' })
  await waitFor(async () => (await getDoc()) === 'alpha!', 'typed !')
  await key('s', 'KeyS', 83, 4)
  await waitFor(async () => {
    const saved = await evaluate(`JSON.parse(localStorage.getItem('mdp_workspace_v1') || 'null')`)
    return Boolean(saved && JSON.stringify(saved).includes('alpha!'))
  }, 'Cmd+S flushed immediately')
  assert(true, 'Cmd+S saves the latest content immediately')
  assert(await evaluate(`document.body.innerText.includes('已保存到本地')`), 'save status confirms the local save')

  console.log('\n[3] Tab / Shift+Tab indentation')
  await setDoc('line1\nline2')
  await setCursor(0)
  await key('Tab', 'Tab', 9)
  await waitFor(async () => (await getDoc()) === '  line1\nline2', 'Tab indentation')
  assert(true, 'Tab indents the current line by two spaces')
  assert(await isEditorFocused(), 'Tab is handled by the editor and keeps focus')
  await key('Tab', 'Tab', 9, 8)
  await waitFor(async () => (await getDoc()) === 'line1\nline2', 'Shift+Tab outdent')
  assert(true, 'Shift+Tab outdents the current line')

  console.log('\n[4] Enter continues Markdown lists')
  await setDoc('- item')
  await setCursor(6)
  await key('Enter', 'Enter', 13)
  await waitFor(async () => (await getDoc()) === '- item\n- ', 'list continuation')
  assert(true, 'Enter after a bullet continues the list')

  console.log('\n[5] search panel opens/close with keyboard')
  await setDoc('hello world hello')
  await setCursor(0)
  await key('f', 'KeyF', 70, 4)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-search'))`), 'search panel opens')
  assert(true, 'Cmd+F opens the CodeMirror search panel')
  await evaluate(`document.querySelector('.cm-search input')?.focus()`)
  await send('Input.insertText', { text: 'hello' })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'o', code: 'KeyO', windowsVirtualKeyCode: 79 })
  await waitFor(() => evaluate(`document.querySelectorAll('.cm-searchMatch').length >= 2`), 'search matches')
  assert((await evaluate(`document.querySelectorAll('.cm-searchMatch').length`)) >= 2, 'search finds both occurrences')
  await key('Escape', 'Escape', 27)
  await waitFor(() => evaluate(`!document.querySelector('.cm-search')`), 'search panel closes')
  assert(await isEditorFocused(), 'closing search returns focus to the editor')

  console.log('\n[6] toolbar actions keep the selection and focus')
  await setDoc('hello world')
  await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.focus(); v.dispatch({ selection: { anchor: 6, head: 11 } }); })()`)
  await evaluate(`document.querySelector('[aria-controls="format-tools"]').click()`)
  await waitFor(() => evaluate(`document.querySelector('.editor-toolbar').offsetHeight > 0`), 'format tools open')
  const boldRect = await evaluate(`(() => { const b = document.querySelector('button[aria-label="粗体"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`)
  assert(Boolean(boldRect), 'toolbar button has a localized accessible name')
  await clickAt(boldRect.x, boldRect.y)
  await waitFor(async () => (await getDoc()) === 'hello **world**', 'bold wraps selection')
  assert(true, 'bold toolbar action wraps the selected text')
  assert(await isEditorFocused(), 'toolbar click keeps focus in editor')
  const afterBold = await evaluate(`document.querySelector('.cm-content').cmView.view.state.sliceDoc(document.querySelector('.cm-content').cmView.view.state.selection.main.from, document.querySelector('.cm-content').cmView.view.state.selection.main.to)`)
  assert(afterBold === 'world', 'toolbar action keeps the word selected')
  await key('z', 'KeyZ', 90, 4)
  await waitFor(async () => (await getDoc()) === 'hello world', 'undo after toolbar')
  assert(true, 'undo still works after a toolbar action')

  console.log('\n[7] document switch preserves that document undo history')
  await setDoc('alpha')
  await setCursor(5)
  await send('Input.insertText', { text: 'X' })
  await waitFor(async () => (await getDoc()) === 'alphaX', 'typed alphaX')
  await clickSidebarDoc('Markdown to PDF')
  await waitFor(async () => (await getDoc()).includes('## 从家门口出发'), 'switched to default doc')
  await waitFor(isEditorFocused, 'switching doc focuses editor')
  await clickSidebarDoc(testDocTitle)
  await waitFor(async () => (await getDoc()) === 'alphaX', 'switched back to test doc')
  await waitFor(isEditorFocused, 'switching back focuses editor')
  await key('z', 'KeyZ', 90, 4)
  await waitFor(async () => (await getDoc()) === 'alpha', 'undo history survived document switch')
  assert(true, 'undo history is preserved per document across switching')
  await key('z', 'KeyZ', 90, 4 | 8)
  await waitFor(async () => (await getDoc()) === 'alphaX', 'redo history survived document switch')
  assert(true, 'redo history is preserved per document across switching')

  console.log('\n[8] preview toggle preserves undo history and scroll position')
  const longDoc = Array.from({ length: 260 }, (_, i) => `Line ${i + 1} — alpha beta gamma delta epsilon zeta eta theta`).join('\n')
  await setDoc(longDoc)
  await setCursor(8)
  await send('Input.insertText', { text: 'Z' })
  await waitFor(async () => (await getDoc()).startsWith('Line 1 —Z'), 'typed in long doc')
  await sleep(300)
  await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.scrollDOM.scrollTop = 700; })()`)
  await sleep(100)
  const savedScroll = await evaluate(`document.querySelector('.cm-content').cmView.view.scrollDOM.scrollTop`)
  assert(savedScroll > 500, 'long document can scroll')
  await clickText(zh.editor.preview)
  await waitFor(() => evaluate(`document.body.innerText.includes('Line 1 —Z')`), 'preview shows content')
  await clickText(zh.editor.editor)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'back to editor')
  await waitFor(isEditorFocused, 'editor regains focus after preview')
  await waitFor(() => evaluate(`document.querySelector('.cm-content').cmView.view.scrollDOM.scrollTop >= 500`), 'scroll restored after preview')
  const restoredScroll = await evaluate(`document.querySelector('.cm-content').cmView.view.scrollDOM.scrollTop`)
  assert(Math.abs(restoredScroll - savedScroll) < 80, 'scroll position is restored after preview toggle')
  await key('z', 'KeyZ', 90, 4)
  await waitFor(async () => !(await getDoc()).includes('—Z'), 'undo after preview toggle')
  assert(true, 'undo history is preserved across preview toggle')

  console.log('\n[9] Markdown table and mind map share the editor source')
  const heading = '## 手稿分支'
  await setDoc('# 手稿\n\n' + heading + '\n\n')
  await setCursor((await getDoc()).length)
  const openTable = async () => {
    await evaluate(`document.querySelector('[data-testid="open-markdown-table"]').click()`)
    await waitFor(() => evaluate(`Boolean(document.querySelector('dialog[data-testid="gfm-table-editor"] input:focus'))`), 'compact table opens')
  }
  await openTable()
  await send('Input.insertText', { text: '路线' })
  await clickText(zh.sheets.gfmSave)
  await waitFor(async () => (await getDoc()).includes('| 路线 |'), 'new table in source')
  await setCursor((await getDoc()).indexOf('路线'))
  await openTable()
  assert(await evaluate(`document.querySelector('dialog input').value === '路线'`), 'caret selects the existing Markdown table')
  await evaluate(`document.querySelector('dialog input').select()`)
  await send('Input.insertText', { text: '步行路线' })
  await clickText(zh.sheets.gfmSave)
  await waitFor(async () => (await getDoc()).includes('| 步行路线 |'), 'updated table in source')
  const source = await getDoc()
  await clickText(zh.mindmap.title)
  await waitFor(() => evaluate(`Array.from(document.querySelectorAll('.markmap-node foreignObject div')).some(el => el.textContent === '手稿分支')`), 'mind map node')
  await evaluate(`Array.from(document.querySelectorAll('.markmap-node foreignObject div')).find(el => el.textContent === '手稿分支').click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="mindmap-locate"]'))`), 'locate action')
  await evaluate(`document.querySelector('[data-testid="mindmap-locate"]').click()`)
  await waitFor(() => evaluate(`document.querySelector('.cm-content')?.cmView.view.state.selection.main.head === ${source.indexOf('手稿分支')}`), 'locate heading')
  assert(await getDoc() === source, 'returning from the map positions the caret without modifying the text')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL EDITING EXPERIENCE CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300); fs.rmSync(profileDir, { recursive: true, force: true })
}
