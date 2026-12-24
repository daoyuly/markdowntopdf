export const SITE_URL = 'https://markdowntopdf.cn'
export const SEO_LAST_MODIFIED = '2026-12-24'

/** Open Graph wants language_TERRITORY; Arabic has no region in our locale table. */
export const getOpenGraphLocale = (locale: string): string => {
  const value = locale.trim()
  if (!value) return 'en_US'
  if (!value.includes('-')) return value === 'ar' ? 'ar_AR' : value
  return value.replace(/-/g, '_')
}

export interface PageSeo {
  title: string
  description: string
  url: string
  indexable: boolean
  structuredData: Record<string, unknown> | null
}

type Translate = (key: string) => string

const normalizePath = (pathname: string): string => {
  const path = pathname.replace(/\/+$/, '')
  return path || '/'
}

const absoluteUrl = (path: string): string =>
  path === '/' ? `${SITE_URL}/` : `${SITE_URL}${path}`

const createBreadcrumb = (name: string, url: string) => ({
  '@type': 'BreadcrumbList',
  '@id': `${url}#breadcrumb`,
  itemListElement: [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Markdown to PDF',
      item: `${SITE_URL}/`,
    },
    {
      '@type': 'ListItem',
      position: 2,
      name,
      item: url,
    },
  ],
})

const createFaq = (url: string, translate: Translate) => ({
  '@type': 'FAQPage',
  '@id': `${url}#faq`,
  mainEntity: ['1', '2', '3', '4'].map((id) => ({
    '@type': 'Question',
    name: translate(`help.faq.q${id}`),
    acceptedAnswer: {
      '@type': 'Answer',
      text: translate(`help.faq.a${id}`),
    },
  })),
  isPartOf: { '@id': `${SITE_URL}/#website` },
})

export const getPageSeo = (
  pathname: string,
  translate: Translate
): PageSeo => {
  const path = normalizePath(pathname)
  const url = absoluteUrl(path)
  const siteTitle = translate('meta.title')
  const siteDescription = translate('meta.description')

  if (path === '/about') {
    const name = translate('footer.slogan')
    const description = translate('brand.statement')
    return {
      title: `${name} | Markdown to PDF`,
      description, url, indexable: true,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': [
          createBreadcrumb(translate('brand.link'), url),
          {
            '@type': 'AboutPage',
            '@id': `${url}#webpage`,
            name, description, url,
            isPartOf: { '@id': `${SITE_URL}/#website` },
            breadcrumb: { '@id': `${url}#breadcrumb` },
          },
        ],
      },
    }
  }

  if (path === '/help') {
    const name = translate('help.title')
    const description = translate('help.intro')
    const title = `${name} | Markdown to PDF`
    const structuredData = {
      '@context': 'https://schema.org',
      '@graph': [
        createBreadcrumb(name, url),
        {
          '@type': 'HowTo',
          '@id': `${url}#quick-start`,
          name: translate('help.quickStart.title'),
          description,
          step: ['1', '2', '3', '4'].map((step) => ({
            '@type': 'HowToStep',
            position: Number(step),
            text: translate(`help.quickStart.step${step}`),
          })),
        },
        createFaq(url, translate),
      ],
    }
    return { title, description, url, indexable: true, structuredData }
  }

  if (path === '/terms' || path === '/privacy') {
    const name =
      path === '/terms' ? translate('terms.title') : translate('privacy.title')
    const description =
      path === '/terms'
        ? translate('terms.intro')
        : translate('privacy.intro')
    const structuredData = {
      '@context': 'https://schema.org',
      '@graph': [
        createBreadcrumb(name, url),
        {
          '@type': 'WebPage',
          '@id': `${url}#webpage`,
          url,
          name,
          description,
          dateModified: SEO_LAST_MODIFIED,
          isPartOf: { '@id': `${SITE_URL}/#website` },
          breadcrumb: { '@id': `${url}#breadcrumb` },
        },
      ],
    }
    return {
      title: `${name} | Markdown to PDF`,
      description,
      url,
      indexable: true,
      structuredData,
    }
  }

  if (path === '/login' || path === '/register') {
    const label =
      path === '/login' ? translate('auth.login') : translate('auth.register')
    return {
      title: `${label} | ${siteTitle}`,
      description: siteDescription,
      url,
      indexable: false,
      structuredData: null,
    }
  }

  if (path === '/stats') {
    return {
      title: `${translate('stats.title')} | ${siteTitle}`,
      description: translate('stats.privacyNote'),
      url,
      indexable: false,
      structuredData: null,
    }
  }

  if (path === '/') {
    return {
      title: siteTitle,
      description: siteDescription,
      url,
      indexable: true,
      structuredData: null,
    }
  }

  return {
    title: siteTitle,
    description: siteDescription,
    url,
    indexable: false,
    structuredData: null,
  }
}
