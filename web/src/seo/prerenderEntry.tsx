import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import i18next from 'i18next'
import zh from '../i18n/locales/zh.json'
import AboutPage from '../pages/AboutPage'
import HelpPage from '../pages/HelpPage'
import TermsPage from '../pages/TermsPage'
import PrivacyPage from '../pages/PrivacyPage'
import { getPageSeo, type PageSeo } from './pageSeo'

const i18n = i18next.createInstance()
void i18n.use(initReactI18next).init({
  lng: 'zh',
  fallbackLng: 'zh',
  resources: { zh: { translation: zh } },
  interpolation: { escapeValue: false },
  initImmediate: false,
})

export const PRERENDER_ROUTES = ['/about', '/help', '/terms', '/privacy'] as const

const PAGES = {
  '/about': AboutPage,
  '/help': HelpPage,
  '/terms': TermsPage,
  '/privacy': PrivacyPage,
} as const

export const renderRoute = (route: (typeof PRERENDER_ROUTES)[number]): string => {
  const Page = PAGES[route]
  return renderToStaticMarkup(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(
        MemoryRouter,
        { initialEntries: [route] },
        createElement(Page)
      )
    )
  )
}

export const getRouteSeo = (route: (typeof PRERENDER_ROUTES)[number]): PageSeo =>
  getPageSeo(route, (key) => String(i18n.t(key)))
