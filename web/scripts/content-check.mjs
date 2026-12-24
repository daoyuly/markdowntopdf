// Offline copy checks. Run with node scripts/content-check.mjs after npm run build.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8')
const zh = JSON.parse(readFileSync(new URL('../src/i18n/locales/zh.json', import.meta.url), 'utf8'))
const sitemap = read('sitemap.xml')
const routes = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => new URL(url))
const pages = new Map(routes.map(url => [url.pathname, read(url.pathname.slice(1).replace(/\/?$/, '/') + 'index.html')]))
const visible = html => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, '')
  .replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&')
const titles = new Set()
let answers = 0
for (const url of routes) {
  const html = pages.get(url.pathname)
  const body = visible(html.split('<body>')[1])
  const title = html.match(/<title>([^<]*)<\/title>/)[1]
  const description = html.match(/<meta name="description" content="([^"]*)"/)[1]
  assert(!titles.has(title), title)
  titles.add(title)
  assert(html.includes('rel="canonical" href="' + url.href + '"'), url.pathname)
  assert(html.includes('property="og:description" content="' + description + '"'), url.pathname)
  assert(html.includes('name="twitter:description" content="' + description + '"'), url.pathname)
  assert.equal((html.match(/<h1\b/g) || []).length, 1, url.pathname)
  if (url.pathname === '/') {
    assert.equal(title, zh.meta.title)
    assert.equal(description, zh.meta.description)
  }
  if (!url.pathname.startsWith('/en/')) assert(body.includes(zh.footer.slogan), url.pathname)
  const graph = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .flatMap(([, text]) => JSON.parse(text)['@graph'])
  for (const item of graph) {
    if (item['@type'] === 'FAQPage') for (const q of item.mainEntity) {
      assert(body.includes(q.name) && body.includes(q.acceptedAnswer.text), q.name)
      answers++
    }
    if (item['@type'] === 'HowTo') for (const step of item.step) {
      assert(body.includes(step.text), step.text)
    }
  }
  for (const [, hash] of html.matchAll(/href="#([^"]+)"/g)) {
    assert(html.includes('id="' + hash + '"'), url.pathname + '#' + hash)
  }
}
assert.equal(answers, 16)
for (const file of ['llms.txt', 'llms-full.txt']) {
  const content = read(file)
  assert(content.includes(zh.footer.slogan) && content.includes('DeepSeek') && content.includes('web-lmstudio'))
  for (const [, path, anchor] of content.matchAll(/https:\/\/markdowntopdf\.cn(\/[\w/-]*)(?:#([\w-]+))?/g)) {
    if (path === '/llms-full') continue
    const html = pages.get(path)
    assert(html && (!anchor || html.includes('id="' + anchor + '"')), file + ' ' + path + '#' + anchor)
  }
}
console.log('Verified ' + pages.size + ' indexed pages, ' + answers + ' visible FAQ answers, HowTo steps and both LLM references.')
