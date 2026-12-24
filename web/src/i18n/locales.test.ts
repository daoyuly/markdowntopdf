import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const EXPECTED_LOCALES = [
  'en',
  'zh',
  'zh-TW',
  'ja',
  'es',
  'fr',
  'pt',
  'de',
  'it',
  'nl',
  'pl',
  'ru',
  'uk',
  'ko',
  'ar',
  'hi',
  'id',
  'ms',
  'tr',
  'vi',
  'th',
  'sv',
  'cs',
  'he',
  'bo',
  'ug',
  'mn',
  'kk',
]

type FlatLocale = Record<string, string>

const flatten = (value: unknown, prefix = ''): FlatLocale => {
  const out: FlatLocale = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof child === 'string') {
      out[path] = child
    } else {
      Object.assign(out, flatten(child, path))
    }
  }
  return out
}

const placeholders = (text: string): string[] =>
  Array.from(text.matchAll(/{{\s*([A-Za-z0-9_]+)\s*}}/g), (match) => match[1]).sort()

const localeDir = join(process.cwd(), 'src/i18n/locales')
const files = readdirSync(localeDir)
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.replace(/\.json$/, ''))
  .sort()

assert.deepEqual([...files].sort(), [...EXPECTED_LOCALES].sort(), 'locale files match the supported list')

const en = flatten(
  JSON.parse(readFileSync(join(localeDir, 'en.json'), 'utf8')) as Record<string, unknown>
)
const keys = Object.keys(en).sort()

for (const code of EXPECTED_LOCALES) {
  const locale = flatten(
    JSON.parse(readFileSync(join(localeDir, `${code}.json`), 'utf8')) as Record<string, unknown>
  )
  assert.deepEqual(Object.keys(locale).sort(), keys, `${code}: same translation keys as en`)
  for (const key of keys) {
    assert.ok(locale[key].trim().length > 0, `${code}: ${key} must not be empty`)
    assert.deepEqual(
      placeholders(locale[key]),
      placeholders(en[key]),
      `${code}: placeholders must match en for ${key}`
    )
  }
}

for (const code of EXPECTED_LOCALES) {
  const raw = readFileSync(join(localeDir, code + '.json'), 'utf8')
  const messages = flatten(JSON.parse(raw))
  assert.ok(messages['privacy.sections.use.body'].includes('web-lmstudio'), code)
  assert.ok(messages['brand.explain'].includes('Markdown'), code)
  assert.ok(messages['meta.title'].includes('Markdown'), code)
  assert.ok(messages['meta.description'].includes('PDF'), code)
  assert.ok(messages['meta.description'].includes('Markdown') || messages['meta.title'].includes('Markdown to PDF'), code)
}

const zh = JSON.parse(readFileSync(join(localeDir, 'zh.json'), 'utf8'))
assert.equal(zh.footer.slogan, '写下想法，看见思路。')
assert.ok(zh.privacy.sections.use.body.includes('全文快照'))
assert.ok(zh.privacy.sections.statistics.body.includes('随机访客标识'))
assert.ok(zh.privacy.sections.account.body.includes('不会删除本地笔记'))
assert.ok(zh.help.localData.paragraph3.includes('登录不会同步草稿'))
assert.ok(en['privacy.sections.use.body'].includes('full text'))
assert.ok(en['privacy.sections.use.body'].includes('address you configured'))
assert.ok(en['help.localData.paragraph3'].includes('does not sync drafts'))

console.log(`locale tests passed (${EXPECTED_LOCALES.length} locales, ${keys.length} keys each)`)
