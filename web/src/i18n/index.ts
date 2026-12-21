import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { i18nConfig, languageInfo, normalizeLanguageCode } from './config'
import type { LanguageCode } from './types'

// 导入语言包（所有语言随主包打包，避免切换语言时额外请求）
import en from './locales/en.json'
import zh from './locales/zh.json'
import zhTW from './locales/zh-TW.json'
import ja from './locales/ja.json'
import es from './locales/es.json'
import fr from './locales/fr.json'
import pt from './locales/pt.json'
import de from './locales/de.json'
import it from './locales/it.json'
import nl from './locales/nl.json'
import pl from './locales/pl.json'
import ru from './locales/ru.json'
import uk from './locales/uk.json'
import ko from './locales/ko.json'
import ar from './locales/ar.json'
import hi from './locales/hi.json'
import id from './locales/id.json'
import ms from './locales/ms.json'
import tr from './locales/tr.json'
import vi from './locales/vi.json'
import th from './locales/th.json'
import sv from './locales/sv.json'
import cs from './locales/cs.json'
import he from './locales/he.json'
import bo from './locales/bo.json'
import ug from './locales/ug.json'
import mn from './locales/mn.json'
import kk from './locales/kk.json'

const resources = {
  en: { translation: en },
  zh: { translation: zh },
  'zh-TW': { translation: zhTW },
  ja: { translation: ja },
  es: { translation: es },
  fr: { translation: fr },
  pt: { translation: pt },
  de: { translation: de },
  it: { translation: it },
  nl: { translation: nl },
  pl: { translation: pl },
  ru: { translation: ru },
  uk: { translation: uk },
  ko: { translation: ko },
  ar: { translation: ar },
  hi: { translation: hi },
  id: { translation: id },
  ms: { translation: ms },
  tr: { translation: tr },
  vi: { translation: vi },
  th: { translation: th },
  sv: { translation: sv },
  cs: { translation: cs },
  he: { translation: he },
  bo: { translation: bo },
  ug: { translation: ug },
  mn: { translation: mn },
  kk: { translation: kk },
}

const applyDocumentLanguage = (language: string) => {
  if (typeof document === 'undefined') return
  const info = languageInfo[language as LanguageCode]
  document.documentElement.lang = info?.locale ?? language
  document.documentElement.dir = info?.direction ?? 'ltr'
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: i18nConfig.fallbackLng,
    debug: i18nConfig.debug,
    interpolation: i18nConfig.interpolation,

    detection: {
      order: i18nConfig.detectionOrder,
      caches: i18nConfig.caches,
      convertDetectedLanguage: normalizeLanguageCode,
    },

    ns: i18nConfig.namespaces,
    defaultNS: i18nConfig.defaultNS,

    // 只加载精确的受支持语言代码（zh-TW 不能被折叠成 zh）
    supportedLngs: i18nConfig.supportedLanguages,
    nonExplicitSupportedLngs: true,
    load: 'currentOnly',
    preload: i18nConfig.supportedLanguages,

    react: {
      useSuspense: false,
    },

    initImmediate: false,
  })

i18n.on('languageChanged', applyDocumentLanguage)
applyDocumentLanguage(i18n.language)

export default i18n
