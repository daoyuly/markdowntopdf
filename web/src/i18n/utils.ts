import i18n, { loadLanguageResources } from './index'
import { LANGUAGE_DEFINITIONS, getLanguageInfo } from './config'
import type { LanguageCode, LanguageInfo } from './types'

/**
 * 获取当前语言（始终返回受支持的语言代码）
 */
export const getCurrentLanguage = (): LanguageCode =>
  getLanguageInfo(i18n.resolvedLanguage ?? i18n.language).code

/**
 * 切换语言
 */
export const changeLanguage = async (language: LanguageCode | string): Promise<void> => {
  await loadLanguageResources(language)
  await i18n.changeLanguage(language)
  localStorage.setItem('i18nextLng', language)
}

/**
 * 获取支持的语言列表
 */
export const getSupportedLanguages = (): LanguageInfo[] => LANGUAGE_DEFINITIONS

/**
 * 格式化日期
 */
export const formatDate = (date: Date, options?: Intl.DateTimeFormatOptions): string => {
  const locale = getLanguageInfo(getCurrentLanguage()).locale

  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    ...options,
  }).format(date)
}

/**
 * 格式化数字
 */
export const formatNumber = (number: number, options?: Intl.NumberFormatOptions): string => {
  const locale = getLanguageInfo(getCurrentLanguage()).locale

  return new Intl.NumberFormat(locale, options).format(number)
}

/**
 * 格式化货币
 */
export const formatCurrency = (amount: number, currency: string = 'USD'): string => {
  const locale = getLanguageInfo(getCurrentLanguage()).locale

  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
  }).format(amount)
}

/**
 * 获取语言方向 (LTR/RTL)
 */
export const getTextDirection = (): 'ltr' | 'rtl' =>
  getLanguageInfo(getCurrentLanguage()).direction

/**
 * 检查是否为当前语言
 */
export const isCurrentLanguage = (language: string): boolean => {
  return getCurrentLanguage() === language
}

/**
 * 获取语言名称
 */
export const getLanguageName = (languageCode: string): string => {
  return getLanguageInfo(languageCode).name
}
