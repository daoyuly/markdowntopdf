export type LanguageCode =
  | 'en'
  | 'zh'
  | 'zh-TW'
  | 'ja'
  | 'es'
  | 'fr'
  | 'pt'
  | 'de'
  | 'it'
  | 'nl'
  | 'pl'
  | 'ru'
  | 'uk'
  | 'ko'
  | 'ar'
  | 'hi'
  | 'id'
  | 'ms'
  | 'tr'
  | 'vi'
  | 'th'
  | 'sv'
  | 'cs'
  | 'he'
  | 'bo'
  | 'ug'
  | 'mn'
  | 'kk'

export interface LanguageInfo {
  code: LanguageCode
  /** Native language name shown in the language switcher. */
  name: string
  englishName: string
  flag: string
  locale: string
  direction: 'ltr' | 'rtl'
}

// 翻译函数的类型
export type TranslationFunction = (key: string, options?: any) => string
