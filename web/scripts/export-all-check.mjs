import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { unzipSync, strFromU8 } = await import(pathToFileURL(path.join(webRoot, 'node_modules/fflate/esm/browser.js')).href)

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const port = Number(process.env.CDP_PORT || 9270)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-export-'))
const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-export-zip-'))
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const stamp = Date.now()
const latestContent = '# 最新编辑\n\n尚未等待自动保存内容\n'
const documents = [
  { id: 'exp-1', title: '主文档', content: '# 主文档\n\n第一份内容 🎉\n\n- 项目 A\n- 项目 B\n', createdAt: stamp - 4000, updatedAt: stamp - 1000 },
  { id: 'exp-2', title: '主文档', content: '# 第二份同名文档\n\nSecond body\n', createdAt: stamp - 3000, updatedAt: stamp - 2000 },
  { id: 'exp-3', title: 'a/b:c*?', content: '# 特殊文件名\n\nThird body\n', createdAt: stamp - 2000, updatedAt: stamp - 3000 },
  { id: 'exp-4', title: '   ', content: '# 无标题文档\n\nFourth body\n', createdAt: stamp - 1000, updatedAt: stamp - 4000 },
]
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
  const waitFor = async (check, message, timeout = 30000) => { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(120) } throw new Error('TIMEOUT: ' + message) }
  const assert = (c, m) => { if (!c) throw new Error('ASSERT FAILED: ' + m); console.log('  PASS  ' + m) }

  const workspace = { version: 1, activeDocumentId: 'exp-1', documents }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('i18nextLng', 'zh'); localStorage.setItem('mdp_workspace_v1', ${JSON.stringify(JSON.stringify(workspace))}); } catch (e) {}` })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor ready')
  await sleep(300)

  console.log('\n[1] export-all button and archive download')
  const button = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(zh.documents.exportAll)}); if (!b) return null; const r = b.getBoundingClientRect(); return { disabled: b.disabled, title: b.title, width: r.width, height: r.height } })()`)
  assert(Boolean(button) && button.width > 0 && button.height > 0, 'export-all button is visible in the sidebar')
  assert(button.disabled === false, 'export-all button is enabled when documents exist')
  assert(button.title === zh.documents.exportAllTitle, 'export-all button has a descriptive title')
  await send('Page.captureScreenshot').then((r) => fs.writeFileSync(path.join(os.tmpdir(), 'mdp-export-all.png'), Buffer.from(r.data, 'base64'))).catch(() => {})
  try { await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir }) } catch { await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir }) }
  await evaluate(`Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(zh.documents.exportAll)}).click()`)
  let zipFile = null
  for (let i = 0; i < 200; i += 1) {
    const files = fs.readdirSync(downloadDir).filter((n) => n.endsWith('.zip'))
    if (files.length) { zipFile = path.join(downloadDir, files[0]); if (fs.statSync(zipFile).size > 100) break }
    await sleep(100)
  }
  assert(Boolean(zipFile), 'ZIP download starts')
  assert(/^markdowntopdf-markdown-\d{4}-\d{2}-\d{2}-\d{4}\.zip$/.test(path.basename(zipFile)), 'archive filename is timestamped')
  const entries = unzipSync(new Uint8Array(fs.readFileSync(zipFile)))
  const entryNames = Object.keys(entries)
  console.log('  entries:', entryNames)
  assert(entryNames.includes('manifest.json'), 'ZIP contains manifest.json')
  assert(entryNames.filter((n) => n.endsWith('.md')).length === 4, 'ZIP contains one Markdown file per document')
  assert(new Set(entryNames.map((n) => n.toLowerCase())).size === entryNames.length, 'ZIP entry names are unique')
  const manifest = JSON.parse(strFromU8(entries['manifest.json']))
  assert(manifest.format === 'markdowntopdf-markdown-export' && manifest.version === 1, 'manifest identifies the export format/version')
  assert(manifest.documents.length === 4, 'manifest lists all four documents')
  const byId = Object.fromEntries(manifest.documents.map((d) => [d.id, d]))
  for (const doc of documents) {
    const n = byId[doc.id].fileName
    assert(entryNames.includes(n), 'manifest filename present in ZIP: ' + n)
    const content = strFromU8(entries[n])
    assert(content === doc.content, 'Markdown content round-trips byte-for-byte: ' + doc.id)
  }
  assert(byId['exp-1'].fileName === '主文档.md' && byId['exp-2'].fileName === '主文档 (2).md', 'duplicate titles get unique filenames')
  assert(!/[<>:"/\\|?*]/.test(byId['exp-3'].fileName) && byId['exp-3'].fileName.endsWith('.md'), 'invalid filename characters are sanitized')
  assert(byId['exp-4'].fileName === '未命名文档.md', 'blank title uses the localized untitled name')
  assert(manifest.documents.every((d) => typeof d.createdAt === 'number' && typeof d.updatedAt === 'number'), 'manifest metadata includes timestamps')

  console.log('\n[2] feedback and repeatability')
  await waitFor(() => evaluate(`document.body.innerText.includes('${zh.documents.exportDone.replace('{{count}}', '4')}')`), 'export success message')
  assert(true, 'success message reports the exported document count')
  assert(await evaluate(`document.body.innerText.includes(${JSON.stringify(zh.documents.exportDone.replace('{{count}}', '4'))})`), 'success feedback is visible')
  // second click should work as well (remove the previous file: the archive name has minute precision)
  fs.rmSync(zipFile)
  await evaluate(`Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(zh.documents.exportAll)}).click()`)
  let secondZip = null
  for (let i = 0; i < 100 && !secondZip; i += 1) { await sleep(100); secondZip = fs.readdirSync(downloadDir).find((n) => n.endsWith('.zip')) ?? null }
  assert(Boolean(secondZip), 'export-all can be run a second time')
  assert(await evaluate(`!Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(zh.documents.exportingAll)})`), 'button returns from the exporting state after download')

  console.log('\n[3] export includes the latest editor content before autosave')
  await evaluate(`(() => { const v = document.querySelector('.cm-content').cmView.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: ${JSON.stringify(latestContent)} } }); })()`)
  await sleep(30)
  for (const n of fs.readdirSync(downloadDir)) if (n.endsWith('.zip')) fs.rmSync(path.join(downloadDir, n))
  await evaluate(`Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === ${JSON.stringify(zh.documents.exportAll)}).click()`)
  let editedZip = null
  for (let i = 0; i < 100 && !editedZip; i += 1) { await sleep(100); editedZip = fs.readdirSync(downloadDir).find((n) => n.endsWith('.zip')) ?? null }
  assert(Boolean(editedZip), 'export after typing produces a ZIP')
  const editedEntries = unzipSync(new Uint8Array(fs.readFileSync(path.join(downloadDir, editedZip))))
  const editedManifest = JSON.parse(strFromU8(editedEntries['manifest.json']))
  const editedDoc = editedManifest.documents.find((d) => d.id === 'exp-1')
  assert(editedDoc.contentLength === latestContent.length, 'manifest reflects the latest content length')
  assert(strFromU8(editedEntries[editedDoc.fileName]) === latestContent, 'ZIP contains current editor content before the 400ms autosave debounce')
  await waitFor(() => evaluate(`Boolean(document.querySelector('input[aria-label]'))`), 'editor still ready')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL EXPORT-ALL CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(300)
  fs.rmSync(profileDir, { recursive: true, force: true })
  fs.rmSync(downloadDir, { recursive: true, force: true })
}
