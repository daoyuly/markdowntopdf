import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { getLanguageInfo, i18nConfig, languageInfo, normalizeLanguageCode } from './config'
import { loadLocale } from './loadLocale'
import type { LanguageCode } from './types'

// 导入语言包（所有语言随主包打包，避免切换语言时额外请求）
import en from './locales/en.json'
import zh from './locales/zh.json'
import zhTW from './locales/zh-TW.json'

const resources = {
  en: { translation: en },
  zh: { translation: zh },
  'zh-TW': { translation: zhTW },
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

    react: {
      useSuspense: false,
    },

    initImmediate: false,
  })

export const loadLanguageResources = async (language: string): Promise<void> => {
  const code = getLanguageInfo(language).code
  if (i18n.hasResourceBundle(code, 'translation')) return
  const messages = await loadLocale(code)
  i18n.addResourceBundle(code, 'translation', messages, true, true)
}

const initialLanguage = getLanguageInfo(i18n.language).code
export const i18nReady = (async () => {
  await loadLanguageResources(initialLanguage)
  if (i18n.language !== initialLanguage) {
    await i18n.changeLanguage(initialLanguage)
  }
})()

i18n.on('languageChanged', applyDocumentLanguage)
applyDocumentLanguage(i18n.language)

export default i18n
