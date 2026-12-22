import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// End-to-end check for the local Web Sheet feature. Run against a built app:
//   npx vite preview --port 4173 --strictPort --host 127.0.0.1
//   node scripts/sheet-integration-check.mjs http://127.0.0.1:4173
const appUrl = process.argv[2] ?? 'http://127.0.0.1:4173'
const chromePath =
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-sheet-'))
const port = Number(process.env.CDP_PORT || 9252)
const chrome = spawn(
  chromePath,
  [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--window-size=1400,1000', 'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'ignore'] }
)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const connections = []
const problems = []
let chromeProcessClosed = false

function connect(webSocketDebuggerUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(webSocketDebuggerUrl)
    const pending = new Map()
    let nextId = 0
    ws.addEventListener('open', () => resolve(api))
    ws.addEventListener('error', reject)
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.id && pending.has(message.id)) {
        const pendingCall = pending.get(message.id)
        pending.delete(message.id)
        if (message.error) pendingCall.reject(new Error(JSON.stringify(message.error)))
        else pendingCall.resolve(message.result)
      } else if (message.method === 'Runtime.exceptionThrown') {
        problems.push('exception: ' + JSON.stringify(message.params.exceptionDetails).slice(0, 600))
      } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        problems.push(
          'console.error: ' +
            message.params.args.map((arg) => arg.value ?? arg.description).join(' ').slice(0, 600)
        )
      }
    })
    const send = (method, params = {}) =>
      new Promise((resolveCall, rejectCall) => {
        const id = ++nextId
        pending.set(id, { resolve: resolveCall, reject: rejectCall })
        ws.send(JSON.stringify({ id, method, params }))
      })
    const evaluate = async (expression) => {
      const result = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })
      if (result.exceptionDetails) {
        throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 1000))
      }
      return result.result.value
    }
    const api = { ws, send, evaluate, close: () => ws.close() }
    connections.push(api)
    return api
  })
}

const waitFor = async (check, message, timeout = 25000) => {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try {
      if (await check()) return
    } catch {
      // Keep polling while the page is between route transitions.
    }
    await sleep(100)
  }
  throw new Error('TIMEOUT: ' + message)
}
const assert = (condition, message) => {
  if (!condition) throw new Error('ASSERT FAILED: ' + message)
  console.log('  PASS  ' + message)
}

async function main() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break
    } catch {
      // Chrome is still starting.
    }
    await sleep(100)
  }

  const first = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then(
    (response) => response.json()
  )
  const page = await connect(first.webSocketDebuggerUrl)
  await page.send('Page.enable')
  await page.send('Runtime.enable')

  const clickAt = async (target, x, y) => {
    await target.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1,
    })
    await target.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1,
    })
    await sleep(150)
  }
  const pressEnter = async (target) => {
    await target.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
    })
    await target.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
    })
    await sleep(150)
  }
  const typeIntoCell = async (target, text) => {
    await target.send('Input.insertText', { text })
    await sleep(150)
    await pressEnter(target)
  }
  const readStoredDocs = () =>
    page.evaluate(`new Promise((resolve, reject) => {
      const request = indexedDB.open('mdp_sheets_v1')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const query = request.result.transaction('sheets', 'readonly').objectStore('sheets').getAll()
        query.onsuccess = () => resolve(query.result.map((doc) => ({ id: doc.id, title: doc.title, revision: doc.revision, preview: doc.preview })))
        query.onerror = () => reject(query.error)
      }
    })`)

  console.log('\n[1] standalone sheet: create, edit, formula and autosave')
  await page.send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => page.evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor loaded')
  await page.evaluate(`localStorage.setItem('i18nextLng', 'zh'); location.href = '/sheets'`)
  await waitFor(() => page.evaluate(`document.body.innerText.includes('新建工作表')`), 'sheets list loaded')
  assert(
    await page.evaluate(`document.body.innerText.includes('还没有工作表')`),
    'empty sheet list explains the feature'
  )
  await page.evaluate(
    `Array.from(document.querySelectorAll('button')).find((button) => button.textContent.trim() === '新建工作表').click()`
  )
  await waitFor(() => page.evaluate(`location.pathname.startsWith('/sheets/sht_')`), 'new sheet route')
  await waitFor(
    () => page.evaluate(`document.querySelectorAll('[data-testid="sheet-editor-page"] canvas').length > 0`),
    'Univer canvas on standalone sheet page',
    30000
  )
  await sleep(1200)
  assert(
    await page.evaluate(`document.querySelector('[data-testid="sheet-save-status"]').textContent.includes('已保存于')`),
    'standalone sheet starts with a saved state and no false conflict banner'
  )
  const initialId = await page.evaluate(`location.pathname.split('/').pop()`)

  // Cell positions in the 1400px viewport: A1, B1, C1.
  await clickAt(page, 88, 80)
  await typeIntoCell(page, 'hello')
  await clickAt(page, 180, 80)
  await typeIntoCell(page, '2')
  await clickAt(page, 275, 80)
  await typeIntoCell(page, '=B1*2')
  await sleep(1600)
  const docsAfterEdit = await readStoredDocs()
  assert(docsAfterEdit.length === 1, 'one SheetDoc is stored in IndexedDB')
  assert(docsAfterEdit[0].revision >= 2, 'editing bumps the local revision')
  assert(
    JSON.stringify(docsAfterEdit[0].preview.rows[0]) === JSON.stringify(['hello', '2', '4']),
    'autosave stores the values and the formula result (4)'
  )

  console.log('\n[2] editor insertion + shared preview data')
  await page.send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => page.evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after navigating back')
  await sleep(400)
  await page.evaluate(`document.querySelector('[data-open-sheet-picker]').click()`)
  await waitFor(() => page.evaluate(`Boolean(document.querySelector('[data-testid="sheet-picker"]'))`), 'sheet picker')
  await page.evaluate(
    `Array.from(document.querySelectorAll('[data-testid="sheet-picker"] button')).find((button) => button.textContent.includes('未命名工作表')).click()`
  )
  await waitFor(
    () => page.evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString().includes('\`\`\`sheet id="')`),
    'sheet reference fence inserted'
  )
  await page.evaluate(
    `Array.from(document.querySelectorAll('.editor-view-bar button')).find((button) => button.textContent.includes('预览')).click()`
  )
  await waitFor(
    () => page.evaluate(`document.querySelector('[data-sheet-embed]')?.innerText.includes('hello') === true`),
    'embedded sheet preview shows live SheetDoc data',
    30000
  )
  const embedText = await page.evaluate(`document.querySelector('[data-sheet-embed]').innerText`)
  assert(embedText.includes('2') && embedText.includes('4'), 'preview includes values and computed formula result')
  assert(
    await page.evaluate(
      `Array.from(document.querySelectorAll('[data-sheet-embed] button')).some((button) => button.textContent.includes('打开编辑'))`
    ),
    'embedded sheet has an edit entry'
  )
  await waitFor(
    () =>
      page.evaluate(
        `JSON.parse(localStorage.getItem('mdp_workspace_v1') || '{}').documents?.some((doc) => doc.content.includes('| hello | 2 | 4 |')) === true`
      ),
    'document autosave with the generated GFM fallback table'
  )
  assert(true, 'Markdown carries the generated GFM fallback table')

  await page.send('Page.reload')
  await waitFor(() => page.evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor after reload')
  await page.evaluate(
    `Array.from(document.querySelectorAll('.editor-view-bar button')).find((button) => button.textContent.includes('预览')).click()`
  )
  await waitFor(
    () => page.evaluate(`document.querySelector('[data-sheet-embed]')?.innerText.includes('hello') === true`),
    'embedded sheet preview after reload'
  )
  assert(true, 'SheetDoc + Markdown reference survive a reload')

  console.log('\n[3] another tab edits the same SheetDoc; preview updates through BroadcastChannel')
  const sheetId = await page.evaluate(`document.querySelector('[data-sheet-embed]').getAttribute('data-sheet-embed')`)
  assert(sheetId === initialId, 'the embedded reference points at the sheet created above')
  const secondTarget = await fetch(
    `http://127.0.0.1:${port}/json/new?${encodeURIComponent(appUrl + '/sheets/' + sheetId)}`,
    { method: 'PUT' }
  ).then((response) => response.json())
  const second = await connect(secondTarget.webSocketDebuggerUrl)
  await second.send('Page.enable')
  await second.send('Runtime.enable')
  await waitFor(
    () => second.evaluate(`document.querySelectorAll('[data-testid="sheet-editor-page"] canvas').length > 0`),
    'second tab Univer canvas',
    30000
  )
  await sleep(1200)
  await clickAt(second, 180, 80)
  await typeIntoCell(second, '9')
  await sleep(1800)
  try {
    await waitFor(
      () => page.evaluate(`document.querySelector('[data-sheet-embed]')?.innerText.includes('18') === true`),
      'first tab preview updates from the other tab',
      8000
    )
    assert(true, 'editing in a second tab updates the editor preview (and recalculates B1*2 = 18)')
  } finally {
    second.close()
  }
  await page.send('Page.bringToFront')
  await sleep(300)

  console.log('\n[4] GFM table: edit values, keep alignment, save and undo')
  await page.evaluate(
    `Array.from(document.querySelectorAll('.editor-view-bar button')).find((button) => button.textContent.includes('编辑器')).click()`
  )
  await waitFor(() => page.evaluate(`Boolean(document.querySelector('.cm-content'))`), 'editor view before GFM test')
  const gfmMarkdown = '# GFM test\n\n| Name | Score |\n| :--- | ---: |\n| Alice | 1 |\n| Bob | 2 |\n'
  await page.evaluate(
    `(() => { const view = document.querySelector('.cm-content').cmView.view; view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(gfmMarkdown)} } }); return view.state.doc.toString() })()`
  )
  await sleep(300)
  await page.evaluate(
    `Array.from(document.querySelectorAll('.editor-view-bar button')).find((button) => button.textContent.includes('预览')).click()`
  )
  await waitFor(
    () => page.evaluate(`Boolean(document.querySelector('[data-edit-gfm-table]'))`),
    'GFM table edit action'
  )
  await page.evaluate(`document.querySelector('[data-edit-gfm-table]').click()`)
  await waitFor(
    () => page.evaluate(`Boolean(document.querySelector('[data-testid="gfm-table-editor"]'))`),
    'GFM table editor opens'
  )
  await sleep(1800)
  assert(
    await page.evaluate(`document.querySelectorAll('[data-testid="gfm-table-editor"] canvas').length > 0`),
    'Univer is loaded on demand for the GFM table editor'
  )
  await clickAt(page, 205, 122) // B2 = the first Score cell
  await typeIntoCell(page, 'NEW')
  await sleep(500)
  await page.evaluate(
    `Array.from(document.querySelectorAll('button')).find((button) => button.textContent.trim() === '保存到 Markdown').click()`
  )
  await waitFor(
    () => page.evaluate(`Boolean(document.querySelector('.cm-content'))`),
    'returns to Markdown editing after save'
  )
  const edited = await page.evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  assert(edited.includes('| Alice | NEW |'), 'GFM edit wrote the new cell value back')
  assert(edited.includes('| :--- | ---: |'), 'GFM edit preserved existing column alignment')
  assert(edited.includes('| Bob | 2 |'), 'other rows are unchanged')
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90, modifiers: 4,
  })
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90, modifiers: 4,
  })
  await sleep(400)
  const undone = await page.evaluate(`document.querySelector('.cm-content').cmView.view.state.doc.toString()`)
  assert(undone.includes('| Alice | 1 |') && !undone.includes('NEW'), 'one undo restores the table after GFM save')

  if (problems.length > 0) {
    console.log('\nCaptured console problems:')
    for (const problem of problems.slice(0, 10)) console.log(' ', problem)
  }
  assert(problems.length === 0, 'no console errors or uncaught exceptions during the flow')
  console.log('\nALL SHEET CHECKS PASSED')
}

try {
  await main()
} catch (error) {
  console.error('SHEET CHECK FAILED:', error)
  if (problems.length > 0) console.error(problems.slice(0, 10))
  process.exitCode = 1
} finally {
  for (const connection of connections) {
    try { connection.close() } catch {}
  }
  if (!chromeProcessClosed) chrome.kill('SIGKILL')
}
