import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Globe } from 'lucide-react'
import { LANGUAGE_DEFINITIONS, getLanguageInfo } from '../i18n/config'
import { loadLocale } from '../i18n/loadLocale'
import type { LanguageCode } from '../i18n/types'

const LanguageSwitcher = () => {
  const { i18n, t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const current = getLanguageInfo(i18n.resolvedLanguage ?? i18n.language)

  useEffect(() => {
    if (!isOpen) return

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  const handleLanguageChange = async (languageCode: LanguageCode) => {
    setIsOpen(false)
    try {
      if (!i18n.hasResourceBundle(languageCode, 'translation')) {
        const messages = await loadLocale(languageCode)
        i18n.addResourceBundle(languageCode, 'translation', messages, true, true)
      }
      await i18n.changeLanguage(languageCode)
      localStorage.setItem('i18nextLng', languageCode)
    } catch (error) {
      console.error('Failed to load language resources:', error)
    }
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={t('common.language')}
        title={t('common.language')}
        className="language-switcher-button flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors"
      >
        <Globe size={16} />
        <span>{current.flag}</span>
        <span className="hidden xl:inline">{current.name}</span>
        <ChevronDown size={14} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label={t('common.language')}
          className="fixed inset-x-2 top-16 z-50 max-h-[70vh] overflow-y-auto rounded-md bg-white p-2 shadow-lg ring-1 ring-black ring-opacity-5 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[22rem] sm:max-w-[calc(100vw-2rem)]"
        >
          <div className="grid grid-cols-2 gap-1">
            {LANGUAGE_DEFINITIONS.map((language) => {
              const isActive = current.code === language.code
              return (
                <button
                  key={language.code}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  lang={language.locale}
                  dir={language.direction}
                  onClick={() => handleLanguageChange(language.code)}
                  className={`flex items-center gap-2 w-full text-left px-2 py-1.5 rounded text-sm transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-700 font-medium'
                      : 'text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <span className="text-base flex-shrink-0">{language.flag}</span>
                  <span className="truncate flex-1">{language.name}</span>
                  {isActive && <Check size={14} className="flex-shrink-0 text-blue-600" />}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export default LanguageSwitcher
