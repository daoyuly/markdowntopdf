import type { LanguageCode, LanguageInfo } from './types'

/**
 * 中文（简体/繁体）以及后续加入的国内少数民族语言，
 * 统一使用中华人民共和国国旗标识。
 */
export const CHINA_FLAG = '🇨🇳'

/**
 * Every language the UI ships with. The first seven are the primary set;
 * the remaining entries are additional smaller-language coverage.
 *
 * `name` is written in the language itself so users can always find their
 * own language in the switcher, regardless of the current UI language.
 */
export const LANGUAGE_DEFINITIONS: LanguageInfo[] = [
  { code: 'en', name: 'English (US)', englishName: 'American English', flag: '🇺🇸', locale: 'en-US', direction: 'ltr' },
  { code: 'zh', name: '简体中文', englishName: 'Simplified Chinese', flag: CHINA_FLAG, locale: 'zh-CN', direction: 'ltr' },
  { code: 'zh-TW', name: '繁體中文', englishName: 'Traditional Chinese', flag: CHINA_FLAG, locale: 'zh-TW', direction: 'ltr' },
  { code: 'ja', name: '日本語', englishName: 'Japanese', flag: '🇯🇵', locale: 'ja-JP', direction: 'ltr' },
  { code: 'es', name: 'Español', englishName: 'Spanish', flag: '🇪🇸', locale: 'es-ES', direction: 'ltr' },
  { code: 'fr', name: 'Français', englishName: 'French', flag: '🇫🇷', locale: 'fr-FR', direction: 'ltr' },
  { code: 'pt', name: 'Português', englishName: 'Portuguese', flag: '🇧🇷', locale: 'pt-BR', direction: 'ltr' },
  { code: 'de', name: 'Deutsch', englishName: 'German', flag: '🇩🇪', locale: 'de-DE', direction: 'ltr' },
  { code: 'it', name: 'Italiano', englishName: 'Italian', flag: '🇮🇹', locale: 'it-IT', direction: 'ltr' },
  { code: 'nl', name: 'Nederlands', englishName: 'Dutch', flag: '🇳🇱', locale: 'nl-NL', direction: 'ltr' },
  { code: 'pl', name: 'Polski', englishName: 'Polish', flag: '🇵🇱', locale: 'pl-PL', direction: 'ltr' },
  { code: 'ru', name: 'Русский', englishName: 'Russian', flag: '🇷🇺', locale: 'ru-RU', direction: 'ltr' },
  { code: 'uk', name: 'Українська', englishName: 'Ukrainian', flag: '🇺🇦', locale: 'uk-UA', direction: 'ltr' },
  { code: 'ko', name: '한국어', englishName: 'Korean', flag: '🇰🇷', locale: 'ko-KR', direction: 'ltr' },
  { code: 'ar', name: 'العربية', englishName: 'Arabic', flag: '🇸🇦', locale: 'ar', direction: 'rtl' },
  { code: 'hi', name: 'हिन्दी', englishName: 'Hindi', flag: '🇮🇳', locale: 'hi-IN', direction: 'ltr' },
  { code: 'id', name: 'Bahasa Indonesia', englishName: 'Indonesian', flag: '🇮🇩', locale: 'id-ID', direction: 'ltr' },
  { code: 'ms', name: 'Bahasa Melayu', englishName: 'Malay', flag: '🇲🇾', locale: 'ms-MY', direction: 'ltr' },
  { code: 'tr', name: 'Türkçe', englishName: 'Turkish', flag: '🇹🇷', locale: 'tr-TR', direction: 'ltr' },
  { code: 'vi', name: 'Tiếng Việt', englishName: 'Vietnamese', flag: '🇻🇳', locale: 'vi-VN', direction: 'ltr' },
  { code: 'th', name: 'ไทย', englishName: 'Thai', flag: '🇹🇭', locale: 'th-TH', direction: 'ltr' },
  { code: 'sv', name: 'Svenska', englishName: 'Swedish', flag: '🇸🇪', locale: 'sv-SE', direction: 'ltr' },
  { code: 'cs', name: 'Čeština', englishName: 'Czech', flag: '🇨🇿', locale: 'cs-CZ', direction: 'ltr' },
  { code: 'he', name: 'עברית', englishName: 'Hebrew', flag: '🇮🇱', locale: 'he-IL', direction: 'rtl' },
  // 中国少数民族语言（统一使用中华人民共和国国旗）
  { code: 'bo', name: 'བོད་སྐད', englishName: 'Tibetan', flag: CHINA_FLAG, locale: 'bo-CN', direction: 'ltr' },
  { code: 'ug', name: 'ئۇيغۇرچە', englishName: 'Uyghur', flag: CHINA_FLAG, locale: 'ug-CN', direction: 'rtl' },
  { code: 'mn', name: 'Монгол хэл', englishName: 'Mongolian', flag: CHINA_FLAG, locale: 'mn-MN', direction: 'ltr' },
  { code: 'kk', name: 'Қазақша', englishName: 'Kazakh', flag: CHINA_FLAG, locale: 'kk-KZ', direction: 'ltr' },
]

export const languageInfo = Object.fromEntries(
  LANGUAGE_DEFINITIONS.map((language) => [language.code, language])
) as Record<LanguageCode, LanguageInfo>

export const supportedLanguages: LanguageCode[] = LANGUAGE_DEFINITIONS.map(
  (language) => language.code
)

/** Look up language metadata by i18next/resolved language code. */
export const getLanguageInfo = (code?: string | null): LanguageInfo => {
  if (code && code in languageInfo) {
    return languageInfo[code as LanguageCode]
  }
  return languageInfo.en
}

export const isLanguageSupported = (code: string): code is LanguageCode =>
  code in languageInfo

/**
 * Map a browser language (e.g. zh-HK, pt-BR, en-GB) onto a supported UI
 * language. Traditional Chinese regions get 繁體中文; other regional variants
 * fall back to their base language, and unknown languages to English.
 */
export const normalizeLanguageCode = (language: string): LanguageCode => {
  const lower = language.trim().toLowerCase().replace(/_/g, '-')
  if (!lower) return 'en'

  if (
    lower === 'zh-tw' ||
    lower === 'zh-hk' ||
    lower === 'zh-mo' ||
    lower.includes('hant')
  ) {
    return 'zh-TW'
  }
  if (lower.startsWith('zh')) return 'zh'

  const exact = LANGUAGE_DEFINITIONS.find(
    (language) => language.code.toLowerCase() === lower
  )
  if (exact) return exact.code

  const base = lower.split('-')[0]
  const baseMatch = LANGUAGE_DEFINITIONS.find(
    (language) => language.code.toLowerCase() === base
  )
  return baseMatch?.code ?? 'en'
}

export const i18nConfig = {
  defaultLanguage: 'en' as LanguageCode,
  supportedLanguages,
  detectionOrder: ['localStorage', 'navigator', 'htmlTag'],
  // Do not cache an automatically detected language. Without an explicit
  // choice, each load should follow the current browser/system language.
  // LanguageSwitcher and utils.changeLanguage persist only deliberate choices.
  caches: [],
  namespaces: ['translation'],
  defaultNS: 'translation',
  fallbackLng: 'en' as LanguageCode,
  interpolation: {
    escapeValue: false, // React already escapes values
  },
  debug: import.meta.env.DEV,
}

export const getStoredLanguage = (): LanguageCode => {
  const stored = localStorage.getItem('i18nextLng')
  return stored && isLanguageSupported(stored) ? stored : 'en'
}

export const getBrowserLanguage = (): LanguageCode => {
  return normalizeLanguageCode(navigator.language || 'en')
}
