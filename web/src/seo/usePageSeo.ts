import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { getLanguageInfo, normalizeLanguageCode } from '../i18n/config'
import { getOpenGraphLocale, getPageSeo } from './pageSeo'

const PAGE_JSONLD_ID = 'mdp-page-jsonld'

const setMetaContent = (selector: string, content: string) => {
  document.head.querySelector(selector)?.setAttribute('content', content)
}

const setLinkHref = (selector: string, href: string) => {
  document.head.querySelector(selector)?.setAttribute('href', href)
}

export const usePageSeo = () => {
  const { t, i18n } = useTranslation()
  const location = useLocation()

  useEffect(() => {
    const seo = getPageSeo(location.pathname, (key) => String(t(key)))
    const activeLanguage = normalizeLanguageCode(i18n.resolvedLanguage || i18n.language || 'en')
    const ogLocale = getOpenGraphLocale(getLanguageInfo(activeLanguage).locale)
    document.title = seo.title

    setMetaContent('meta[name="description"]', seo.description)
    setMetaContent('meta[property="og:title"]', seo.title)
    setMetaContent('meta[property="og:description"]', seo.description)
    setMetaContent('meta[property="og:url"]', seo.url)
    setMetaContent('meta[property="og:locale"]', ogLocale)
    setMetaContent('meta[name="twitter:title"]', seo.title)
    setMetaContent('meta[name="twitter:description"]', seo.description)
    setLinkHref('link[rel="canonical"]', seo.url)

    const robots = seo.indexable
      ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
      : 'noindex, follow'
    setMetaContent('meta[name="robots"]', robots)
    setMetaContent('meta[name="googlebot"]', robots)

    const existingScript = document.getElementById(PAGE_JSONLD_ID)
    if (seo.structuredData) {
      const script = (existingScript ??
        document.createElement('script')) as HTMLScriptElement
      script.id = PAGE_JSONLD_ID
      script.type = 'application/ld+json'
      script.textContent = JSON.stringify(seo.structuredData)
      if (!existingScript) document.head.appendChild(script)
    } else if (existingScript) {
      existingScript.remove()
    }
  }, [location.pathname, t, i18n.resolvedLanguage])
}
