import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const port = Number(process.env.CDP_PORT || 9253)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-drawing-edit-'))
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
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value }
  const waitFor = async (check, message, timeout = 30000) => { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(100) } throw new Error('TIMEOUT: ' + message) }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }
  const getDoc = () => evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  const clickButtonByText = async (text) => {
    const ok = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true })()`)
    if (!ok) throw new Error('button not found: ' + text)
  }
  const clickModalButton = async (text) => {
    const ok = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('[data-testid="drawing-modal"] button')).find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true })()`)
    if (!ok) throw new Error('modal button not found: ' + text)
  }
  const mouse = async (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 })
  const drag = async (x1, y1, x2, y2) => {
    await mouse('mouseMoved', x1, y1)
    await mouse('mousePressed', x1, y1, 1)
    for (let i = 1; i <= 8; i += 1) await mouse('mouseMoved', x1 + ((x2 - x1) * i) / 8, y1 + ((y2 - y1) * i) / 8, 1)
    await mouse('mouseReleased', x2, y2, 0)
    await sleep(250)
  }
  const initialRectangleScene = async (label) => {
    const key = await evaluate(`Object.keys(localStorage).find((k) => k.endsWith(${JSON.stringify(':' + label)})) || null`)
    if (!key) return { key: null, count: 0 }
    const count = await evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(key)}) || '{}').elements?.filter((e) => e.type === 'rectangle' && !e.isDeleted).length || 0`)
    return { key, count }
  }

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh') } catch (e) {}" })
  await send('Page.navigate', { url: `${appUrl}/` })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor mounted')

  console.log('\n[1] create and insert a drawing')
  await evaluate(`Array.from(document.querySelectorAll('button')).find((b) => b.getAttribute('title') === ${JSON.stringify(zh.drawing.open)}).click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="drawing-modal"] .excalidraw'))`), 'Excalidraw loaded')
  await evaluate(`document.querySelector('[data-testid="drawing-modal"] [aria-label="矩形"]').click()`)
  const canvas = await evaluate(`(() => { const r = document.querySelector('.excalidraw__canvas.interactive').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`)
  await drag(canvas.x + 260, canvas.y + 180, canvas.x + 620, canvas.y + 360)
  await clickModalButton(zh.drawing.insert)
  await waitFor(() => evaluate(`!document.querySelector('[data-testid="drawing-modal"]')`), 'drawing modal closes')
  await waitFor(async () => (await getDoc()).includes('data:image/png;base64,'), 'drawing inserted')
  const initialDoc = await getDoc()
  const refMatch = initialDoc.match(/!\[([^\]]*)\]\[(mdp-drawing-[a-z0-9-]+)\]/)
  assert(Boolean(refMatch), 'drawing is inserted as a Markdown reference image')
  const label = refMatch[2]
  const beforeUrlMatch = initialDoc.match(new RegExp(`^\\[${label}\\]: (data:image/png;base64,[^\\s]+)`, 'm'))
  assert(Boolean(beforeUrlMatch), 'drawing reference definition exists')
  const beforeUrl = beforeUrlMatch[1]
  const bound = await initialRectangleScene(label)
  assert(Boolean(bound.key), 'a scene is bound to the new drawing label')
  assert(bound.count === 1, 'the per-image scene contains the drawn rectangle')

  console.log('\n[2] click the drawing in the preview to edit it')
  await clickButtonByText(zh.editor.preview)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-drawing-edit=${JSON.stringify(label)}]'))`), 'preview exposes edit button')
  await send('Page.captureScreenshot').then((r) => fs.writeFileSync(path.join(os.tmpdir(), 'mdp-drawing-edit-preview.png'), Buffer.from(r.data, 'base64'))).catch(() => {})
  const editButton = await evaluate(`(() => { const b = document.querySelector('[data-drawing-edit=${JSON.stringify(label)}]'); return { text: b.textContent.trim(), label: b.getAttribute('aria-label'), title: b.title }; })()`)
  assert(editButton.text.includes(zh.drawing.editFromDocument), 'preview shows an edit-drawing label')
  assert(editButton.title === zh.drawing.editFromDocument, 'edit control has a title')
  assert(editButton.label.includes(zh.drawing.editFromDocument), 'edit control has an accessible name')
  await evaluate(`document.querySelector('[data-drawing-edit=${JSON.stringify(label)}]').click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="drawing-modal"] .excalidraw'))`), 'edit drawing modal opens')
  assert(await evaluate(`document.querySelector('[data-testid="drawing-modal"]').getAttribute('data-drawing-id') === ${JSON.stringify(label)}`), 'modal opens for the selected drawing label')
  assert(await evaluate(`document.querySelector('[data-testid="drawing-modal"] h2').textContent.trim() === ${JSON.stringify(zh.drawing.editFromDocument)}`), 'modal uses the edit-drawing heading')
  assert(await evaluate(`document.querySelector('[data-testid="drawing-modal"]').innerText.includes(${JSON.stringify(zh.drawing.editingHint)})`), 'modal explains that saving replaces the existing image')
  assert(await evaluate(`Array.from(document.querySelectorAll('[data-testid="drawing-modal"] button')).some((b) => b.textContent.trim() === ${JSON.stringify(zh.drawing.update)})`), 'modal offers update instead of insert')
  assert(!(await evaluate(`Boolean(document.querySelector('[data-testid="drawing-scene-fallback"]'))`)), 'the bound scene opens without a fallback warning')

  console.log('\n[3] modify the drawing and update the existing Markdown image')
  await evaluate(`document.querySelector('[data-testid="drawing-modal"] [aria-label="矩形"]').click()`)
  const canvas2 = await evaluate(`(() => { const r = document.querySelector('.excalidraw__canvas.interactive').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`)
  await drag(canvas2.x + 700, canvas2.y + 300, canvas2.x + 950, canvas2.y + 480)
  await sleep(600)
  await clickModalButton(zh.drawing.update)
  await waitFor(() => evaluate(`!document.querySelector('[data-testid="drawing-modal"]')`), 'edit modal closes after update')
  await sleep(400)
  await clickButtonByText(zh.editor.editor)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after update')
  const afterDoc = await getDoc()
  const afterUrlMatch = afterDoc.match(new RegExp(`^\\[${label}\\]: (data:image/png;base64,[^\\s]+)`, 'm'))
  assert(Boolean(afterUrlMatch), 'the same drawing reference definition still exists')
  assert(afterUrlMatch[1] !== beforeUrl, 'the existing PNG data URL was replaced with the updated drawing')
  assert((afterDoc.match(/mdp-drawing-/g) || []).length === 2, 'updating did not create an extra image reference or definition')
  assert(afterDoc.includes(`![${refMatch[1]}][${label}]`), 'the image reference and alt text are preserved')
  assert((afterDoc.match(/^\[mdp-drawing-[^\]]+\]:/gm) || []).length === 1, 'only one drawing definition remains')
  const updatedBound = await initialRectangleScene(label)
  assert(updatedBound.count === 2, 'the per-image scene now contains both rectangles')
  await clickButtonByText(zh.editor.preview)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-drawing-edit=${JSON.stringify(label)}] img'))`), 'preview image after update')
  assert(await evaluate(`document.querySelector('[data-drawing-edit=${JSON.stringify(label)}] img').src !== ${JSON.stringify(beforeUrl)}`), 'preview displays the updated PNG')

  console.log('\n[4] legacy image fallback uses the document scene and binds after editing')
  await evaluate(`(() => { for (const key of Object.keys(localStorage)) if (key.endsWith(${JSON.stringify(':' + label)})) localStorage.removeItem(key) })()`)
  await evaluate(`document.querySelector('[data-drawing-edit=${JSON.stringify(label)}]').click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="drawing-modal"] .excalidraw'))`), 'legacy fallback modal opens')
  assert(await evaluate(`Boolean(document.querySelector('[data-testid="drawing-scene-fallback"]'))`), 'legacy image shows a scene fallback notice')
  assert(await evaluate(`document.querySelector('[data-testid="drawing-scene-fallback"]').textContent.includes(${JSON.stringify(zh.drawing.legacyScene)})`), 'fallback notice explains that the most recent scene was loaded')
  await clickModalButton(zh.common.close)
  await waitFor(() => evaluate(`!document.querySelector('[data-testid="drawing-modal"]')`), 'legacy modal closes')
  await sleep(300)
  const rebound = await initialRectangleScene(label)
  assert(Boolean(rebound.key) && rebound.count === 2, 'closing the fallback editor binds the loaded scene to the image')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL DRAWING EDIT CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
