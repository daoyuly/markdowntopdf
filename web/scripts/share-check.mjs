// Run against a local frontend with /api proxied to an isolated test backend.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const origin = process.argv[2] ?? 'http://127.0.0.1:4178'
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-share-'))
const chrome = spawn(process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run', '--disable-gpu',
  '--no-default-browser-check', '--no-sandbox', '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore' })
const wait = async (check, label) => {
  for (let i = 0; i < 150; i++) {
    if (await check()) return
    await sleep(100)
  }
  throw new Error('Timeout: ' + label)
}

let ws
try {
  const portFile = path.join(profile, 'DevToolsActivePort')
  await wait(() => fs.existsSync(portFile), 'Chrome')
  const [port, route] = fs.readFileSync(portFile, 'utf8').split('\n')
  ws = new WebSocket('ws://127.0.0.1:' + port + route)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let seq = 0
  const requests = new Map()
  const exceptions = []
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data)
    if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails.text)
    const pending = requests.get(msg.id)
    if (!pending) return
    requests.delete(msg.id)
    if (msg.error) pending.reject(new Error(msg.error.message))
    else pending.resolve(msg.result)
  }
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++seq
    requests.set(id, { resolve, reject })
    ws.send(JSON.stringify({ method, params, sessionId, id }))
  })
  async function tab(context, mobile = false) {
    const browserContextId = context || (await send('Target.createBrowserContext')).browserContextId
    const { targetId } = await send('Target.createTarget', { browserContextId, url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const call = (method, params) => send(method, params, sessionId)
    await call('Runtime.enable')
    await call('Page.enable')
    if (mobile) await call('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true })
    await call('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('i18nextLng','zh'); window.confirm = () => true;
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async () => {throw Error('denied')}}});
        Object.defineProperty(navigator,'share',{value:async item => {window.sharedUrl=item.url}})`,
    })
    const run = async expression => {
      const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description)
      return result.result.value
    }
    const open = async url => {
      await run('window.oldPage = true')
      await call('Page.navigate', { url })
      await wait(() => run('!window.oldPage && document.readyState === "complete"'), 'navigation')
    }
    const find = id => `document.querySelector('[data-testid="${id}"]')`
    const ready = id => wait(() => run(`Boolean(${find(id)} && !${find(id)}.disabled)`), id)
    const click = async id => { await ready(id); await run(find(id) + '.click()') }
    const editor = () => wait(() => run('!!document.querySelector(".cm-content")?.cmView'), 'editor')
    const set = text => run(`(() => { const v=document.querySelector('.cm-content').cmView.view;
      v.dispatch({changes:{from:0,to:v.state.doc.length,insert:${JSON.stringify(text)}}}) })()`)
    const workspace = () => run("JSON.parse(localStorage.getItem('mdp_workspace_v1'))")
    const screenshot = async name => {
      if (!process.env.SHARE_SCREENSHOTS) return
      const { data } = await call('Page.captureScreenshot')
      fs.writeFileSync(path.join(process.env.SHARE_SCREENSHOTS, name + '.png'), Buffer.from(data, 'base64'))
    }
    return { browserContextId, call, run, open, find, ready, click, editor, set, workspace, screenshot }
  }

  const sender = await tab(undefined, true)
  const receiver = await tab()
  const older = await tab(receiver.browserContextId)
  await older.open(origin)
  await older.editor()
  await older.set('A local note')
  await wait(async () => (await older.workspace())?.documents[0].content === 'A local note', 'initial save')
  await sender.open(origin)
  await sender.editor()
  const original = '# Shared snapshot 共享副本\n\n**Original**\n\n|A|B|\n|---|---|\n|1|2|'
  await sender.set(original)
  await sender.click('share-open')
  await sender.ready('share-create')
  assert.equal(await sender.run(sender.find('share-days') + '.value'), '7')
  await sender.screenshot('dialog')
  await sender.click('share-create')
  await sender.ready('share-url')
  const url = await sender.run(sender.find('share-url') + '.value')
  assert.match(url, /\/s\/[a-f0-9]{32}#[\w-]{43}$/)
  await sender.click('share-native')
  assert.equal(await sender.run('window.sharedUrl'), url)
  await sender.screenshot('created')
  await sender.click('share-close')
  await sender.set('Changed after sharing')
  const api = url.split('#')[0].replace('/s/', '/api/shares/')
  const encrypted = await fetch(api)
  assert.equal(encrypted.headers.get('cache-control'), 'no-store')
  assert(!(await encrypted.text()).includes('Shared snapshot'))
  console.log('PASS mobile creation, manual copy, system share and opaque storage')

  await receiver.open(url)
  await receiver.ready('share-notice')
  await receiver.editor()
  assert.equal(await receiver.run('location.href'), origin + '/')
  let data = await receiver.workspace()
  assert.equal(data.documents.length, 2)
  assert.equal(data.documents[0].content, original)
  assert.equal(data.documents[0].title, data.documents[1].title + ' (2)')
  assert.equal(data.documents[1].content, 'A local note')
  const copyId = data.activeDocumentId
  await receiver.screenshot('received')
  await receiver.set('Recipient changed this')
  await older.set('Changed in the old tab')
  await wait(async () => {
    const docs = (await receiver.workspace()).documents
    return docs.some(doc => doc.content === 'Recipient changed this') &&
      docs.some(doc => doc.content === 'Changed in the old tab')
  }, 'concurrent autosaves')
  data = await receiver.workspace()
  assert.equal(data.documents.find(d => d.id === copyId).content, 'Recipient changed this')
  assert(data.documents.some(d => d.content === 'Changed in the old tab'))
  assert.equal((await sender.workspace()).documents[0].content, 'Changed after sharing')
  console.log('PASS independent copy, duplicate title and cross-tab edits')
  await receiver.open(url)
  await receiver.ready('share-again')
  assert.equal((await receiver.workspace()).activeDocumentId, copyId)
  await receiver.click('share-again')
  await wait(async () => (await receiver.workspace()).documents.length === 3, 'fresh copy')
  assert.equal((await receiver.workspace()).documents[0].content, original)
  console.log('PASS repeat visit and explicit new copy')

  const first = await tab()
  const second = await tab(first.browserContextId)
  await Promise.all([first.open(url), second.open(url)])
  await Promise.all([first.ready('share-notice'), second.ready('share-notice')])
  assert.equal((await first.workspace()).documents.filter(doc => doc.shareFingerprint).length, 1)
  console.log('PASS concurrent first visits create a single copy')

  const full = await tab()
  await full.call('Page.addScriptToEvaluateOnNewDocument', {
    source: `const write = Storage.prototype.setItem
      Storage.prototype.setItem = function(key, value) {
        if (key === 'mdp_workspace_v1') throw new DOMException('full', 'QuotaExceededError')
        return write.call(this, key, value)
      }`,
  })
  await full.open(url)
  await full.ready('share-backup')
  assert.equal(await full.workspace(), null)
  console.log('PASS storage failure offers backup without partial import')

  const stranger = await tab()
  await stranger.open(url.split('#')[0] + '#' + 'A'.repeat(43))
  await wait(() => stranger.run(`${stranger.find('share-status')}?.parentElement.querySelector('button') != null`), 'bad key')
  assert(!(await stranger.workspace())?.documents.some(d => d.content === original))
  await sender.click('share-manage')
  await sender.click('share-revoke')
  await wait(async () => (await fetch(api)).status === 404, 'revocation')
  await stranger.open(origin)
  await stranger.editor()
  await stranger.open(url)
  await wait(() => stranger.run(`${stranger.find('share-status')}?.parentElement.querySelector('button') != null`), 'revoked')
  assert(!(await stranger.workspace())?.documents.some(d => d.content === original))
  await receiver.open(url)
  await receiver.ready('share-again')
  assert.equal((await receiver.workspace()).documents.length, 3)
  assert.deepEqual(exceptions, [])
  console.log('PASS wrong key, revocation and retained copies')
} finally {
  ws?.close()
  chrome.kill('SIGTERM')
  await sleep(350)
  fs.rmSync(profile, { recursive: true, force: true })
}
