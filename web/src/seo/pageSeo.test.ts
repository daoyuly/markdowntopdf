import assert from 'node:assert/strict'
import en from '../i18n/locales/en.json'
import { getOpenGraphLocale, getPageSeo, SITE_URL } from './pageSeo'

assert.equal(getOpenGraphLocale('zh-CN'), 'zh_CN')
assert.equal(getOpenGraphLocale('en-US'), 'en_US')
assert.equal(getOpenGraphLocale('ar'), 'ar_AR')
assert.equal(getOpenGraphLocale('ar-EG'), 'ar_EG')
assert.equal(getOpenGraphLocale(''), 'en_US')

const translate = (key: string): string =>
  key.split('.').reduce<unknown>((value, part) => {
    if (value && typeof value === 'object') {
      return (value as Record<string, unknown>)[part]
    }
    return undefined
  }, en) as string

{
  const seo = getPageSeo('/', translate)
  assert.equal(seo.title, en.meta.title)
  assert.equal(seo.description, en.meta.description)
  assert.equal(seo.url, `${SITE_URL}/`)
  assert.equal(seo.indexable, true)
  assert.equal(seo.structuredData, null)
}

{
  const seo = getPageSeo('/about/', translate)
  assert.equal(seo.title, `${en.footer.slogan} | Markdown to PDF`)
  assert.equal(seo.description, en.brand.statement)
  assert.equal(seo.url, `${SITE_URL}/about`)
  assert.equal(seo.indexable, true)
  const graph = seo.structuredData?.['@graph']
  assert.ok(Array.isArray(graph) && graph.some(node => node['@type'] === 'AboutPage'))
}

{
  const seo = getPageSeo('/help', translate)
  assert.equal(seo.title, `${en.help.title} | Markdown to PDF`)
  assert.equal(seo.description, en.help.intro)
  assert.equal(seo.indexable, true)
  const graph = seo.structuredData?.['@graph']
  assert.ok(Array.isArray(graph))
  const faq = graph.find((node) => node['@type'] === 'FAQPage')
  assert.ok(faq)
  assert.equal(faq.mainEntity.length, 4)
  assert.equal(faq.mainEntity[0].name, en.help.faq.q1)
  assert.equal(faq.mainEntity[0].acceptedAnswer.text, en.help.faq.a1)
  const howTo = graph.find((node) => node['@type'] === 'HowTo')
  assert.ok(howTo)
  assert.equal(howTo.step.length, 4)
  assert.equal(howTo.step[0].text, en.help.quickStart.step1)
}

for (const [path, titleKey] of [
  ['/terms', 'terms'],
  ['/privacy', 'privacy'],
] as const) {
  const seo = getPageSeo(`${path}/`, translate)
  assert.equal(seo.title, `${en[titleKey].title} | Markdown to PDF`)
  assert.equal(seo.indexable, true)
  assert.equal(seo.url, `${SITE_URL}${path}`)
  assert.ok(seo.structuredData)
  const graph = seo.structuredData['@graph']
  assert.ok(Array.isArray(graph))
  assert.ok(graph.some((node) => node['@type'] === 'WebPage'))
}

for (const path of ['/login', '/register', '/stats', '/wasm-demo', '/unknown']) {
  assert.equal(getPageSeo(path, translate).indexable, false, `${path} is noindex`)
}
assert.equal(getPageSeo('/login', translate).title, `${en.auth.login} | ${en.meta.title}`)
assert.equal(getPageSeo('/stats', translate).description, en.stats.privacyNote)

console.log('pageSeo tests passed')
