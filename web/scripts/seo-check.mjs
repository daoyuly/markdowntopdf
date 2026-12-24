import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appUrl = (process.argv[2] ?? 'http://127.0.0.1:4178').replace(/\/+$/, '')
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const zh = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/zh.json'), 'utf8'))
const en = JSON.parse(fs.readFileSync(path.join(webRoot, 'src/i18n/locales/en.json'), 'utf8'))
const port = Number(process.env.CDP_PORT || 9284)
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdp-seo-check-'))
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
  const waitFor = async (check, message, timeout = 15000) => {
    const start = Date.now()
    while (Date.now() - start < timeout) { try { if (await check()) return } catch {} await sleep(80) }
    throw new Error('TIMEOUT: ' + message)
  }
  const assert = (c, m) => { if (!c) throw new Error('ASSERTION FAILED: ' + m); console.log('  PASS  ' + m) }

  const fetchPage = async (pathname) => {
    const response = await fetch(appUrl + pathname, { headers: { accept: 'text/html' } })
    assert(response.status === 200, `${pathname} returns 200`)
    return response.text()
  }
  const matchTag = (html, pattern, message = pattern.toString()) => {
    const match = html.match(pattern)
    assert(Boolean(match), message)
    return match ? match[1] : ''
  }
  const textOnly = (html) => html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const jsonLdBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]))
  const flattenGraph = (blocks) => blocks.flatMap((block) => block['@graph'] ?? [block])
  const pageMeta = (html) => ({
    title: matchTag(html, /<title>([\s\S]*?)<\/title>/, 'title is present'),
    description: matchTag(html, /<meta name="description" content="([^"]*)"/, 'meta description is present'),
    canonical: matchTag(html, /<link rel="canonical" href="([^"]*)"/, 'canonical is present'),
    robots: matchTag(html, /<meta name="robots" content="([^"]*)"/, 'robots meta is present'),
    ogTitle: matchTag(html, /<meta property="og:title" content="([^"]*)"/, 'og:title is present'),
    ogDescription: matchTag(html, /<meta property="og:description" content="([^"]*)"/, 'og:description is present'),
    ogUrl: matchTag(html, /<meta property="og:url" content="([^"]*)"/, 'og:url is present'),
    ogLocale: matchTag(html, /<meta property="og:locale" content="([^"]*)"/, 'og:locale is present'),
    twitterTitle: matchTag(html, /<meta name="twitter:title" content="([^"]*)"/, 'twitter:title is present'),
    twitterDescription: matchTag(html, /<meta name="twitter:description" content="([^"]*)"/, 'twitter:description is present'),
    h1Count: (html.replace(/<noscript>[\s\S]*?<\/noscript>/gi, '').match(/<h1\b/g) ?? []).length,
    lang: matchTag(html, /<html lang="([^"]*)"/, 'html lang is present'),
  })

  console.log('\n[1] Static HTML: homepage and content page metadata + schema')
  const homeHtml = await fetchPage('/')
  const home = pageMeta(homeHtml)
  assert(home.title === zh.meta.title, 'home static title matches the localized title')
  assert(home.description === zh.meta.description, 'home description comes from the localized metadata')
  assert(home.canonical === 'https://markdowntopdf.cn/', 'home canonical is absolute and slash-free')
  assert(home.robots.startsWith('index, follow'), 'home is indexable')
  assert(home.ogTitle === home.title && home.twitterTitle === home.title, 'OG/Twitter titles match the document title')
  assert(home.ogDescription === home.description && home.twitterDescription === home.description, 'OG/Twitter descriptions match meta description')
  assert(home.ogUrl === home.canonical, 'og:url matches canonical')
  assert(home.description.length >= 50 && home.description.length <= 160, 'home meta description fits a useful snippet length')
  assert(home.ogLocale === 'zh_CN' && home.lang === 'zh-CN', 'static homepage locale/language is zh-CN')
  const staticHome = homeHtml.replace(/<noscript>[\s\S]*?<\/noscript>/gi, '')
  assert(home.h1Count === 1 && staticHome.includes('<main'), 'home has one heading and a main landmark before JavaScript')
  assert(staticHome.includes('href="https://beian.miit.gov.cn/"') && textOnly(staticHome).includes('京ICP备16032693号-8'), 'home includes the filing link and number')
  for (const href of ['/about', '/help', '/guides/markdown-to-pdf/', '/privacy', '/terms', 'mailto:410747380@qq.com']) {
    assert(staticHome.includes(`href="${href}"`), `home links to ${href} without JavaScript`)
  }
  const homeGraph = flattenGraph(jsonLdBlocks(homeHtml))
  for (const type of ['WebSite', 'WebPage', 'WebApplication', 'Organization']) assert(homeGraph.some((node) => node['@type'] === type), `home JSON-LD contains ${type}`)
  assert(Boolean(homeGraph.find((node) => node['@type'] === 'WebApplication').screenshot), 'WebApplication has a screenshot')
  assert(Boolean(homeGraph.find((node) => node['@type'] === 'WebApplication').softwareHelp), 'WebApplication links its help page')
  assert(Boolean(homeGraph.find((node) => node['@type'] === 'Organization').logo), 'Organization has a logo')

  for (const [route, expectedH1, expectedCanonical] of [
    ['/about', zh.footer.slogan, 'https://markdowntopdf.cn/about'],
    ['/help', zh.help.title, 'https://markdowntopdf.cn/help'],
    ['/terms', zh.terms.title, 'https://markdowntopdf.cn/terms'],
    ['/privacy', zh.privacy.title, 'https://markdowntopdf.cn/privacy'],
  ]) {
    const html = await fetchPage(route)
    const meta = pageMeta(html)
    assert(meta.canonical === expectedCanonical, `${route} canonical`)
    assert(meta.robots.startsWith('index, follow'), `${route} is indexable`)
    assert(meta.title.includes(expectedH1), `${route} title includes the page name`)
    assert(textOnly(html).includes(expectedH1), `${route} has crawlable content`)
    assert(meta.h1Count === 1, `${route} has exactly one real h1 outside noscript`)
    assert(jsonLdBlocks(html).length >= 2, `${route} has page-specific JSON-LD`)
  }

  console.log('\n[2] New bilingual guide pages and reciprocal hreflang')
  const guideZh = await fetchPage('/guides/markdown-to-pdf/')
  const guideEn = await fetchPage('/en/guides/markdown-to-pdf/')
  for (const [label, html, locale, lang] of [['zh', guideZh, 'zh_CN', 'zh-CN'], ['en', guideEn, 'en_US', 'en']]) {
    const meta = pageMeta(html)
    assert(meta.lang === lang && meta.ogLocale === locale, `${label} guide language/locale`)
    assert(meta.robots.startsWith('index, follow'), `${label} guide is indexable`)
    assert(meta.h1Count === 1, `${label} guide has one h1`)
    assert(meta.description.length >= 50 && meta.description.length <= 160, `${label} guide description fits a snippet`)
    const nodes = flattenGraph(jsonLdBlocks(html))
    assert(nodes.some((node) => node['@type'] === 'Article'), `${label} guide exposes an Article`)
    assert(nodes.some((node) => node['@type'] === 'HowTo'), `${label} guide exposes HowTo steps`)
    const faq = nodes.find((node) => node['@type'] === 'FAQPage')
    assert(faq && faq.mainEntity.length === 6, `${label} guide exposes six visible FAQs`)
    assert(nodes.some((node) => node['@type'] === 'BreadcrumbList'), `${label} guide exposes breadcrumbs`)
  }
  assert(guideZh.includes('hreflang="zh-CN" href="https://markdowntopdf.cn/guides/markdown-to-pdf/"'), 'zh guide self-references hreflang')
  assert(guideZh.includes('hreflang="en" href="https://markdowntopdf.cn/en/guides/markdown-to-pdf/"'), 'zh guide points at en guide')
  assert(guideEn.includes('hreflang="en" href="https://markdowntopdf.cn/en/guides/markdown-to-pdf/"'), 'en guide self-references hreflang')
  assert(guideEn.includes('hreflang="zh-CN" href="https://markdowntopdf.cn/guides/markdown-to-pdf/"'), 'en guide points at zh guide')
  assert(guideZh.includes('<a href="/en/guides/markdown-to-pdf/"'), 'zh guide has a visible language switch')
  assert(guideEn.includes('<a href="/guides/markdown-to-pdf/"'), 'en guide has a visible language switch')
  assert(guideZh.includes('href="/"'), 'guide links back to the editor')

  console.log('\n[3] Sitemap, robots and GEO index include the new pages')
  const sitemap = await fetchPage('/sitemap.xml')
  for (const loc of [
    'https://markdowntopdf.cn/', 'https://markdowntopdf.cn/about', 'https://markdowntopdf.cn/help', 'https://markdowntopdf.cn/terms', 'https://markdowntopdf.cn/privacy',
    'https://markdowntopdf.cn/guides/markdown-to-pdf/', 'https://markdowntopdf.cn/en/guides/markdown-to-pdf/',
  ]) assert(sitemap.includes(`<loc>${loc}</loc>`), `sitemap contains ${loc}`)
  assert(sitemap.includes('xmlns:xhtml='), 'sitemap declares xhtml hreflang namespace')
  assert((sitemap.match(/hreflang="zh-CN"/g) ?? []).length >= 2, 'sitemap carries zh hreflang alternates')
  assert((sitemap.match(/hreflang="en"/g) ?? []).length >= 2, 'sitemap carries en hreflang alternates')
  for (const loc of [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])) {
    const route = loc.replace('https://markdowntopdf.cn', '')
    const response = await fetch(appUrl + route, { method: 'HEAD' })
    assert(response.status === 200, `sitemap URL responds 200: ${route}`)
  }
  const robots = await fetchPage('/robots.txt')
  assert(robots.includes('Sitemap: https://markdowntopdf.cn/sitemap.xml'), 'robots.txt advertises the sitemap')
  assert(robots.includes('Allow: /'), 'robots.txt allows public crawling')
  assert(!robots.includes('Disallow: /guides'), 'guide pages are not disallowed by robots.txt')
  const llms = await fetchPage('/llms.txt')
  assert(llms.includes('https://markdowntopdf.cn/guides/markdown-to-pdf/'), 'llms.txt links the guide')
  assert(llms.includes('https://markdowntopdf.cn/en/guides/markdown-to-pdf/'), 'llms.txt links the English guide')
  const llmsFull = await fetchPage('/llms-full.txt')
  assert(llmsFull.includes('https://markdowntopdf.cn/guides/markdown-to-pdf/'), 'llms-full.txt links the guide')

  console.log('\n[4] Browser-rendered homepage: one h1, main landmark, language-aware metadata')
  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', 'zh'); Object.defineProperty(Navigator.prototype, 'doNotTrack', { configurable: true, get: () => '1' }); } catch (e) {}" })
  await send('Page.navigate', { url: appUrl + '/' })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content'))`), 'home editor rendered')
  const readRuntimeSeo = () => evaluate(`(() => ({
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content'),
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    ogLocale: document.querySelector('meta[property="og:locale"]')?.getAttribute('content'),
    ogUrl: document.querySelector('meta[property="og:url"]')?.getAttribute('content'),
    robots: document.querySelector('meta[name="robots"]')?.getAttribute('content'),
    h1s: Array.from(document.querySelectorAll('h1')).map((e) => e.textContent.trim()),
    h1Count: document.querySelectorAll('h1').length,
    mainCount: document.querySelectorAll('main').length,
    lang: document.documentElement.lang,
    ldTypes: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).flatMap((s) => { const d = JSON.parse(s.textContent); return (d['@graph'] || [d]).map((n) => n['@type']) }),
  }))()`)
  let runtime = await readRuntimeSeo()
  assert(runtime.title === zh.meta.title, 'browser title matches localized metadata after mount')
  assert(runtime.description === zh.meta.description, 'browser description updated after mount')
  assert(runtime.canonical === 'https://markdowntopdf.cn/' && runtime.ogUrl === runtime.canonical, 'browser canonical/og:url consistent')
  assert(runtime.robots.startsWith('index, follow'), 'home remains indexable after mount')
  assert(runtime.h1Count === 1 && runtime.h1s[0] === zh.meta.title, 'home has exactly one h1 (visually hidden page title)')
  assert(runtime.mainCount === 1, 'homepage has a main landmark')
  assert(runtime.ldTypes.includes('WebPage') && runtime.ldTypes.includes('WebApplication'), 'page-level schema survives app boot')
  assert(runtime.ogLocale === 'zh_CN' && runtime.lang === 'zh-CN', 'Chinese runtime locale is exposed in OG and html lang')

  await evaluate(`localStorage.setItem('i18nextLng', 'en')`)
  await send('Page.reload', { ignoreCache: true })
  await waitFor(() => evaluate(`Boolean(document.querySelector('.cm-content')) && document.title === ${JSON.stringify(en.meta.title)} && document.querySelector('h1')?.textContent.trim() === ${JSON.stringify(en.meta.title)}`), 'English metadata and editor h1 applied after language switch')
  runtime = await readRuntimeSeo()
  assert(runtime.title === en.meta.title, 'English runtime title matches locale metadata')
  assert(runtime.description === en.meta.description, 'English runtime description matches locale metadata')
  assert(runtime.h1Count === 1 && runtime.h1s[0] === en.meta.title, 'English h1 follows the UI language')
  assert(runtime.ogLocale === 'en_US' && runtime.lang === 'en-US', 'English OG locale/html lang updated')
  assert(runtime.ldTypes.includes('WebPage'), 'schema remains present after language switch')

  console.log('\nproblems captured:', problems.length)
  problems.forEach((p) => console.log(p))
  assert(problems.length === 0, 'no console errors or runtime exceptions')
  console.log('\nALL SEO CHECKS PASSED')
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM'); await sleep(200)
  fs.rmSync(profileDir, { recursive: true, force: true })
}
