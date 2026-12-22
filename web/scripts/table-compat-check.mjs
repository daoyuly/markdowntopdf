import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9294)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-table-compat-'))
const chrome = spawn(
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-crash-reporter',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1440,1000',
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'ignore'] }
)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let ws
const problems = []

try {
  for (let index = 0; index < 120; index += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break
    } catch {}
    await sleep(100)
  }
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then(
    (response) => response.json()
  )
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve)
    ws.addEventListener('error', reject)
  })

  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) request.reject(new Error(JSON.stringify(message.error)))
      else request.resolve(message.result)
    } else if (message.method === 'Runtime.exceptionThrown') {
      problems.push('exception: ' + JSON.stringify(message.params.exceptionDetails).slice(0, 500))
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      problems.push(
        'console.error: ' +
          message.params.args
            .map((arg) => arg.value ?? arg.description)
            .join(' ')
            .slice(0, 400)
      )
    }
  })

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const waitFor = async (check, message, timeout = 20000) => {
    const start = Date.now()
    while (Date.now() - start < timeout) {
      try {
        if (await check()) return
      } catch {}
      await sleep(80)
    }
    throw new Error('TIMEOUT: ' + message)
  }
  const assert = (condition, message) => {
    if (!condition) throw new Error('ASSERT FAILED: ' + message)
    console.log('  PASS  ' + message)
  }
  const getDoc = () => evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  const setDoc = async (text) => {
    await evaluate(`(() => {
      const view = document.querySelector('.cm-content').cmView.view
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(text)} },
        selection: { anchor: 0 },
      })
    })()`)
    await waitFor(async () => (await getDoc()) === text, 'document content set')
  }
  const clickViewButton = async (label) => {
    await evaluate(
      `Array.from(document.querySelectorAll('.editor-view-bar button')).find((button) => button.textContent.includes(${JSON.stringify(label)})).click()`
    )
  }
  const readPreview = () =>
    evaluate(`(() => {
      const root = document.querySelector('.markdown-document--preview')
      if (!root) return null
      const table = root.querySelector('table')
      return {
        table: Boolean(table),
        headers: Array.from(root.querySelectorAll('table thead th')).map((cell) => cell.textContent.trim()),
        rows: Array.from(root.querySelectorAll('table tbody tr')).map((row) =>
          Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent.trim())
        ),
        paragraphs: Array.from(root.querySelectorAll('p')).map((node) => node.textContent.trim()),
        editOffset: root.querySelector('[data-edit-gfm-table]')?.getAttribute('data-edit-gfm-table') ?? null,
      }
    })()`)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (error) {}",
  })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('.cm-content'))`),
    'editor mounted'
  )
  await waitFor(async () => (await getDoc()).length > 0, 'initial document loaded')

  const gluedLead = [
    '兼容这种表格 | 异常 | 真正丢的东西 | 通常靠哪些机制接住 |',
    '| --- | --- | --- |',
    '| 搜索过程中服务器重启 | 已完成的搜索结果 | 任务表、断点恢复、执行日志 |',
  ].join('\n')
  console.log('\n[1] A sentence glued to the table header renders as a paragraph plus table')
  await setDoc(gluedLead)
  await clickViewButton(zh.editor.preview)
  await waitFor(async () => (await readPreview())?.table === true, 'glued-lead table rendered')
  let preview = await readPreview()
  assert(preview.paragraphs.includes('兼容这种表格'), 'the introducing sentence is its own paragraph')
  assert(
    JSON.stringify(preview.headers) ===
      JSON.stringify(['异常', '真正丢的东西', '通常靠哪些机制接住']),
    'the three actual columns become the table header'
  )
  assert(
    JSON.stringify(preview.rows) ===
      JSON.stringify([['搜索过程中服务器重启', '已完成的搜索结果', '任务表、断点恢复、执行日志']]),
    'the body row is kept intact'
  )
  assert(
    preview.editOffset === String(gluedLead.indexOf('| 异常')),
    'the table edit action points at the real header offset'
  )
  await clickViewButton(zh.editor.editor)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'back to editor')
  assert((await getDoc()) === gluedLead, 'the original Markdown source is not rewritten')

  console.log('\n[2] The same table without outer pipes is already a valid GFM table')
  const noOuterPipes = [
    '异常 | 真正丢的东西 | 通常靠哪些机制接住',
    '--- | --- | ---',
    '搜索过程中服务器重启 | 已完成的搜索结果 | 任务表、断点恢复、执行日志',
  ].join('\n')
  await setDoc(noOuterPipes)
  await clickViewButton(zh.editor.preview)
  await waitFor(async () => (await readPreview())?.table === true, 'outer-pipe-less table rendered')
  preview = await readPreview()
  assert(preview.headers.length === 3 && preview.headers[0] === '异常', 'outer pipes are optional')
  assert(preview.rows[0].length === 3, 'all three body cells are present')

  console.log('\n[3] The recovered table can still open the GFM table editor')
  await clickViewButton(zh.editor.editor)
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor before edit')
  await setDoc(gluedLead)
  await clickViewButton(zh.editor.preview)
  await waitFor(() => evaluate(`Boolean(document.querySelector('[data-edit-gfm-table]'))`), 'table edit action')
  await evaluate(`document.querySelector('[data-edit-gfm-table]').click()`)
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('[data-testid="gfm-table-editor"]'))`),
    'GFM table editor opens'
  )
  assert(true, 'the recovered table opens its editor from the original source offsets')
  await evaluate(
    `Array.from(document.querySelectorAll('[data-testid="gfm-table-editor"] button')).find((button) => button.textContent.trim() === ${JSON.stringify(zh.common.close)}).click()`
  )
  await waitFor(
    () => evaluate(`!document.querySelector('[data-testid="gfm-table-editor"]')`),
    'GFM table editor closes'
  )

  console.log('\nproblems captured:', problems.length)
  problems.forEach((problem) => console.log(problem))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL TABLE COMPATIBILITY CHECKS PASSED')
} finally {
  try {
    ws?.close()
  } catch {}
  chrome.kill('SIGTERM')
  await sleep(200)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
