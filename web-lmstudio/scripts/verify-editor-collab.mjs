/**
 * End-to-end check for the editor ↔ web-lmstudio text collaboration.
 *
 * Prerequisites:
 *   - the markdown editor is running at the given URL (default http://127.0.0.1:3000)
 *   - the current web-lmstudio build is copied to web/public/web-lmstudio
 *
 * Run: node scripts/verify-editor-collab.mjs [editor-url]
 */
import http from 'node:http'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const baseUrl = (process.argv[2] ?? 'http://127.0.0.1:3000').replace(/\/+$/, '')
const here = dirname(fileURLToPath(import.meta.url))
const checks = []
const check = (name, detail = '') => {
  checks.push({ name, ok: true })
  console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`)
}
const assert = (condition, message) => {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`)
}

const mockRequests = []
const mockServer = http.createServer((request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Headers', '*')
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  if (request.method === 'OPTIONS') {
    response.writeHead(204)
    response.end()
    return
  }
  if (request.url === '/v1/models') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ data: [{ id: 'mock-editor-model' }] }))
    return
  }
  if (request.url === '/v1/chat/completions' && request.method === 'POST') {
    let body = ''
    request.on('data', (chunk) => {
      body += chunk
    })
    request.on('end', () => {
      const parsed = JSON.parse(body)
      mockRequests.push(parsed)
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      const text = '本地服务写回的润色结果：这是被编辑器选中的第二段文字。'
      let index = 0
      const timer = setInterval(() => {
        if (index >= text.length) {
          response.write('data: [DONE]\n\n')
          response.end()
          clearInterval(timer)
          return
        }
        const part = text.slice(index, index + 6)
        index += 6
        response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`)
      }, 12)
    })
    return
  }
  response.writeHead(404)
  response.end()
})
await new Promise((resolveListen) => mockServer.listen(0, '127.0.0.1', resolveListen))
const mockPort = mockServer.address().port
const mockBase = `http://127.0.0.1:${mockPort}/v1`

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-features=WebGPU'],
})

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => {
    try {
      localStorage.setItem('i18nextLng', 'zh')
    } catch {
      /* ignore */
    }
  })

  const editor = await context.newPage()
  const editorErrors = []
  editor.on('pageerror', (error) => editorErrors.push(error.message))
  editor.on('console', (message) => {
    if (
      message.type() === 'error' &&
      !message.text().includes('api/stats') &&
      !message.text().includes('status of 500')
    ) {
      editorErrors.push(message.text())
    }
  })
  await editor.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
  await editor.locator('.cm-content').waitFor({ timeout: 20000 })
  check('markdown editor loads')

  const doc = [
    '# 协同测试',
    '',
    '这是第一段文字，需要被更简洁地改写。',
    '',
    '这是第二段文字，它将被替换。',
    '',
    '最后一段保持不变。',
  ].join('\n')
  const selected = '这是第一段文字，需要被更简洁地改写。'
  await editor.evaluate(
    ({ doc, selected }) => {
      const view = document.querySelector('.cm-content').cmView.view
      const from = doc.indexOf(selected)
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: doc },
        selection: { anchor: from, head: from + selected.length },
      })
      view.focus()
    },
    { doc, selected },
  )
  await editor.getByRole('button', { name: '用 web-lmstudio 协同' }).waitFor()
  check('editor toolbar exposes the web-lmstudio link')

  const [webLmStudio] = await Promise.all([
    context.waitForEvent('page'),
    editor.getByRole('button', { name: '用 web-lmstudio 协同' }).click(),
  ])
  const studioErrors = []
  webLmStudio.on('pageerror', (error) => studioErrors.push(error.message))
  webLmStudio.on('console', (message) => {
    if (message.type() === 'error') studioErrors.push(message.text())
  })
  await webLmStudio.waitForLoadState('domcontentloaded')
  await webLmStudio.locator('.collab-panel').waitFor({ timeout: 15000 })
  assert(
    webLmStudio.url().includes('/web-lmstudio/index.html?session=') &&
      webLmStudio.url().includes('&editor='),
    'web-lmstudio URL should carry session and editor ids',
  )
  assert((await webLmStudio.locator('.collab-excerpt').innerText()).includes('第一段文字'), 'selection excerpt should be visible')
  assert((await webLmStudio.locator('.collab-scope').innerText()) === '选区', 'a selection should scope the context to selection')
  assert((await webLmStudio.locator('.chat-heading h1').innerText()).includes('协同 · '), 'a collaboration thread should be created')
  check('link opens web-lmstudio with the selected text over BroadcastChannel')

  // Demo reply → insert at cursor (appends the answer to the editor).
  await webLmStudio.locator('.collab-actions button', { hasText: '更简洁' }).click()
  await webLmStudio.waitForFunction(
    () => !document.querySelector('.send-btn.is-stop') && document.querySelectorAll('.msg-assistant').length >= 1,
    null,
    { timeout: 12000 },
  )
  await webLmStudio.locator('.collab-apply-btn', { hasText: '插入到编辑器' }).click()
  await webLmStudio.locator('.collab-apply-feedback').waitFor({ timeout: 8000 })
  await webLmStudio.waitForTimeout(400)
  let editorDoc = await editor.evaluate(() => document.querySelector('.cm-content').cmView.view.state.doc.toString())
  assert(editorDoc.includes('这是第一段文字，需要被更简洁地改写。'), 'insert should keep original text')
  assert(editorDoc.split('最后一段保持不变。').length === 2, 'insert should produce one copy of the trailing paragraph')
  check('web-lmstudio reply can be inserted into the editor')

  // Local OpenAI-compatible service → real streaming into the shared context.
  await webLmStudio.locator('.nav-item', { hasText: '模型库' }).click()
  await webLmStudio.locator('.page-heading h1').waitFor()
  await webLmStudio.getByRole('button', { name: '配置连接' }).click()
  await webLmStudio.locator('.connector-form input').nth(0).fill(mockBase)
  await webLmStudio.getByRole('button', { name: '测试连接' }).click()
  await webLmStudio.locator('.connector-success').waitFor({ timeout: 5000 })
  assert((await webLmStudio.locator('.connector-form select').inputValue()) === 'mock-editor-model', 'server model should be selectable')
  await webLmStudio.getByRole('button', { name: '用此模型对话' }).click()
  await webLmStudio.locator('.nav-item', { hasText: '对话' }).click()
  await webLmStudio.locator('.collab-panel').waitFor({ timeout: 5000 })
  assert((await webLmStudio.locator('.model-switch-btn').innerText()).includes('mock-editor-model'), 'chat should show the selected local-service model')
  check('model library can connect a real local OpenAI-compatible service')

  // Change the editor selection, then refresh the context.
  const selected2 = '这是第二段文字，它将被替换。'
  await editor.evaluate(
    ({ selected }) => {
      const view = document.querySelector('.cm-content').cmView.view
      const from = view.state.doc.toString().indexOf(selected)
      view.dispatch({ selection: { anchor: from, head: from + selected.length } })
      view.focus()
    },
    { selected: selected2 },
  )
  await webLmStudio.locator('.collab-refresh').click()
  await webLmStudio.waitForFunction(
    () => document.querySelector('.collab-excerpt')?.textContent?.includes('第二段文字'),
    null,
    { timeout: 5000 },
  )
  check('refresh re-reads the current editor selection')

  const requestCountBefore = mockRequests.length
  await webLmStudio.locator('.collab-actions button', { hasText: '润色' }).click()
  await webLmStudio.waitForFunction(
    () => !document.querySelector('.send-btn.is-stop') && document.querySelectorAll('.msg-assistant').length >= 2,
    null,
    { timeout: 12000 },
  )
  assert(mockRequests.length === requestCountBefore + 1, 'the local service should receive the chat request')
  const apiRequest = mockRequests.at(-1)
  assert(apiRequest.model === 'mock-editor-model', 'the request should use the chosen model')
  assert(
    apiRequest.messages.some((message) => typeof message.content === 'string' && message.content.includes('<editor_context')),
    'the request should include the hidden editor context',
  )
  assert(
    apiRequest.messages.some((message) => typeof message.content === 'string' && message.content.includes(selected2)),
    'the request should include the selected text',
  )
  assert(
    (await webLmStudio.locator('.msg-assistant').last().innerText()).includes('本地服务写回的润色结果'),
    'the streaming reply should be rendered in the chat',
  )
  check('chat streams through the local service and sends the editor context')

  await webLmStudio.locator('.collab-apply-btn', { hasText: '替换选区' }).click()
  await webLmStudio.locator('.collab-apply-feedback').waitFor({ timeout: 8000 })
  await webLmStudio.waitForTimeout(400)
  editorDoc = await editor.evaluate(() => document.querySelector('.cm-content').cmView.view.state.doc.toString())
  assert(!editorDoc.includes(selected2), 'the selected text should be replaced')
  assert(editorDoc.includes('本地服务写回的润色结果'), 'the local service reply should be written into the editor')
  assert(editorDoc.includes('这是第一段文字，需要被更简洁地改写。'), 'other paragraphs should stay intact')
  check('the local service reply replaces the selection in the editor')

  // With a collapsed cursor, refresh context returns the whole document.
  await editor.evaluate(() => {
    const view = document.querySelector('.cm-content').cmView.view
    view.dispatch({ selection: { anchor: 0 } })
    view.focus()
  })
  await webLmStudio.locator('.collab-refresh').click()
  await webLmStudio.waitForFunction(
    () => document.querySelector('.collab-scope')?.textContent === '全文',
    null,
    { timeout: 5000 },
  )
  check('collapsed selection refreshes as whole-document context')

  assert(editorErrors.length === 0, `editor console errors: ${editorErrors.join('; ')}`)
  assert(studioErrors.length === 0, `web-lmstudio console errors: ${studioErrors.join('; ')}`)
  check('no unexpected console errors on either page')

  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    mockService: mockBase,
    passed: checks.length,
    failed: 0,
    checks,
  }
  await writeFile(resolve(here, '..', '..', 'docs', 'web-lmstudio-integration.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(`\n${checks.length}/${checks.length} collaboration checks passed.\n`)
  await context.close()
} catch (error) {
  console.error('\nCollaboration verification failed:', error?.message ?? error)
  process.exitCode = 1
} finally {
  await browser.close()
  await new Promise((resolveClose) => mockServer.close(resolveClose))
}
