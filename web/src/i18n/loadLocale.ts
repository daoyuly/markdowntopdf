import type { LanguageCode } from './types'

type LocaleModule = { default: Record<string, unknown> }

// English, Simplified Chinese and Traditional Chinese are bundled with the
// shell because they cover the primary audience. Every other locale is a
// separate chunk fetched only when it is selected.
const localeLoaders: Partial<
  Record<LanguageCode, () => Promise<LocaleModule>>
> = {
  ja: () => import('./locales/ja.json'),
  es: () => import('./locales/es.json'),
  fr: () => import('./locales/fr.json'),
  pt: () => import('./locales/pt.json'),
  de: () => import('./locales/de.json'),
  it: () => import('./locales/it.json'),
  nl: () => import('./locales/nl.json'),
  pl: () => import('./locales/pl.json'),
  ru: () => import('./locales/ru.json'),
  uk: () => import('./locales/uk.json'),
  ko: () => import('./locales/ko.json'),
  ar: () => import('./locales/ar.json'),
  hi: () => import('./locales/hi.json'),
  id: () => import('./locales/id.json'),
  ms: () => import('./locales/ms.json'),
  tr: () => import('./locales/tr.json'),
  vi: () => import('./locales/vi.json'),
  th: () => import('./locales/th.json'),
  sv: () => import('./locales/sv.json'),
  cs: () => import('./locales/cs.json'),
  he: () => import('./locales/he.json'),
  bo: () => import('./locales/bo.json'),
  ug: () => import('./locales/ug.json'),
  mn: () => import('./locales/mn.json'),
  kk: () => import('./locales/kk.json'),
}

export const hasLazyLocale = (language: LanguageCode): boolean =>
  Boolean(localeLoaders[language])

export const loadLocale = async (
  language: LanguageCode
): Promise<Record<string, unknown>> => {
  const loader = localeLoaders[language]
  if (!loader) throw new Error(`No loader for locale: ${language}`)
  return (await loader()).default
}
