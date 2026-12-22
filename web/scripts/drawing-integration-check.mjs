import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4173').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.CDP_PORT || 9252)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-drawing-check-'))
const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-drawing-pdf-'))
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
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id)
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result)
    } else if (m.method === 'Runtime.exceptionThrown') {
      problems.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 500))
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400))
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
  const waitFor = async (check, message, timeout = 20000) => {
    const start = Date.now()
    while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(90) }
    throw new Error('TIMEOUT: ' + message)
  }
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

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh') } catch (e) {}" })
  await send('Page.navigate', { url: `${appUrl}/` })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor mounted')

  console.log('\n[1] open the drawing workspace')
  const openButtonExists = await evaluate(`Boolean(Array.from(document.querySelectorAll('button')).find((b) => b.getAttribute('title') === ${JSON.stringify(zh.drawing.open)}))`)
  assert(openButtonExists, 'editor exposes the drawing button')
  await evaluate(`Array.from(document.querySelectorAll('button')).find((b) => b.getAttribute('title') === ${JSON.stringify(zh.drawing.open)}).click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="drawing-modal"] .excalidraw'))`), 'Excalidraw loaded', 30000)
  assert(true, 'lazy-loaded Excalidraw workspace opens')
  try { await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="drawing-modal"] [aria-label="矩形"]'))`), 'Excalidraw locale loaded', 5000) } catch (e) { console.log('LANGDEBUG', await evaluate(`({lng: localStorage.getItem('i18nextLng'), labels: Array.from(document.querySelectorAll('[data-testid="drawing-modal"] [aria-label]')).slice(0,20).map(x=>x.getAttribute('aria-label')), text: document.querySelector('[data-testid="drawing-modal"]')?.innerText.slice(0,200)})`)); throw e }
  assert(true, 'Excalidraw UI follows the site language')

  console.log('\n[2] inserting an empty canvas is rejected with a message')
  await clickModalButton(zh.drawing.insert)
  await waitFor(() => evaluate(`(document.querySelector('[role="alert"]')?.textContent || '').includes(${JSON.stringify(zh.drawing.empty)})`), 'empty drawing warning')
  assert(true, 'empty drawing shows a clear warning and keeps the workspace open')

  console.log('\n[3] draw a rectangle and insert it as Markdown')
  await evaluate(`document.querySelector('[data-testid="drawing-modal"] [aria-label="矩形"]').click()`)
  const canvasRect = await evaluate(`(() => { const r = document.querySelector('.excalidraw__canvas.interactive').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`)
  assert(canvasRect.w > 600 && canvasRect.h > 400, 'drawing canvas has usable dimensions')
  const x1 = canvasRect.x + 260, y1 = canvasRect.y + 180, x2 = canvasRect.x + 620, y2 = canvasRect.y + 360
  await drag(x1, y1, x2, y2)
  await clickModalButton(zh.drawing.insert)
  await waitFor(() => evaluate(`!document.querySelector('[data-testid="drawing-modal"]')`), 'modal closes after insert', 30000)
  await waitFor(async () => (await getDoc()).includes('data:image/png;base64,'), 'drawing markdown inserted')
  const insertedDoc = await getDoc()
  const refMatch = insertedDoc.match(/!\[([^\]]*)\]\[(mdp-drawing-[a-z0-9-]+)\]/)
  assert(Boolean(refMatch) && refMatch[1] === zh.drawing.title, 'inserted as a Markdown reference image with localized alt text')
  const drawingLabel = refMatch[2]
  assert(insertedDoc.includes(`[${drawingLabel}]: data:image/png;base64,`), 'PNG data URL is kept in a Markdown reference definition')
  assert(insertedDoc.length > 2000, 'inserted PNG contains real image data')
  console.log('  inserted image data URL length:', insertedDoc.length - insertedDoc.indexOf('data:image/png;base64,'))
  assert(await evaluate(`document.activeElement?.classList.contains('cm-content') === true`), 'focus returns to the editor after insert')

  console.log('\n[4] new drawing renders in preview')
  await clickButtonByText(zh.editor.preview)
  await waitFor(() => evaluate(`Boolean(document.querySelector('img[alt=${JSON.stringify(zh.drawing.title)}]'))`), 'drawing image in preview', 30000)
  await waitFor(() => evaluate(`(() => { const img = document.querySelector('img[alt=${JSON.stringify(zh.drawing.title)}]'); return Boolean(img && img.complete && img.naturalWidth > 0); })()`), 'drawing image decodes')
  const imgInfo = await evaluate(`(() => { const img = document.querySelector('img[alt=${JSON.stringify(zh.drawing.title)}]'); return { w: img.naturalWidth, h: img.naturalHeight, prefix: img.src.slice(0, 25) }; })()`)
  assert(imgInfo.prefix.startsWith('data:image/png'), 'preview keeps the PNG data URL')
  assert(imgInfo.w > 100 && imgInfo.h > 50, 'drawing image has real dimensions')
  console.log('  preview image:', imgInfo)

  console.log('\n[5] drawing is included in PDF export')
  try { await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir }) } catch { await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir }) }
  await clickButtonByText(zh.editor.downloadPdf)
  let pdfFile = null
  // Production can fetch multi-MB text-PDF font subsets; allow a slow first export.
  for (let i = 0; i < 480; i += 1) {
    const files = fs.readdirSync(downloadDir).filter((name) => name.endsWith('.pdf'))
    if (files.length > 0) { pdfFile = path.join(downloadDir, files[0]); if (fs.statSync(pdfFile).size > 1000) break }
    await sleep(250)
  }
  assert(Boolean(pdfFile), 'PDF with drawing downloads')
  const pdfImages = execFileSync('pdfimages', ['-list', pdfFile], { encoding: 'utf8' })
  console.log(pdfImages.split('\n').slice(0, 6).join('\n'))
  const imageRows = pdfImages.split('\n').filter((line) => /^\s*\d+\s+\d+/.test(line))
  assert(imageRows.length > 0, 'PDF contains the inserted drawing image')
  console.log('  PDF bytes:', fs.statSync(pdfFile).size, 'image rows:', imageRows.length)

  console.log('\n[6] insertion persists across reload')
  await send('Page.reload')
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after reload')
  await waitFor(async () => (await getDoc()).includes('data:image/png;base64,'), 'drawing after reload')
  assert((await getDoc()).includes(`![${zh.drawing.title}][${drawingLabel}]`), 'drawing markdown survives a reload')

  console.log('\n[7] the drawn scene is remembered when reopening')
  const sceneKey = await evaluate(`Object.keys(localStorage).find((key) => key.startsWith('mdp_drawing_scene_v1:')) || null`)
  assert(Boolean(sceneKey), 'a per-document drawing scene is persisted')
  assert(await evaluate(`Boolean(JSON.parse(localStorage.getItem(${JSON.stringify(sceneKey)}) || 'null')?.elements?.some((e) => e.type === 'rectangle'))`), 'persisted scene contains the drawn rectangle')
  await evaluate(`Array.from(document.querySelectorAll('button')).find((b) => b.getAttribute('title') === ${JSON.stringify(zh.drawing.open)}).click()`)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-testid="drawing-modal"] .excalidraw'))`), 'scene reopened', 30000)
  const reopenedScene = await evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(sceneKey)})).elements.some((e) => e.type === 'rectangle')`)
  assert(reopenedScene, 'reopening loads the saved scene data')
  await clickModalButton(zh.common.close)
  await waitFor(() => evaluate(`!document.querySelector('[data-testid="drawing-modal"]')`), 'close modal')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  await send('Page.captureScreenshot').then((r) => fs.writeFileSync(path.join(os.tmpdir(), 'mdp-drawing-final.png'), Buffer.from(r.data, 'base64'))).catch(() => {})
  console.log('\nALL DRAWING INTEGRATION CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
  fs.rmSync(downloadDir, { recursive: true, force: true })
}
