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

console.log(`locale tests passed (${EXPECTED_LOCALES.length} locales, ${keys.length} keys each)`)
