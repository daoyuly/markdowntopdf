import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import GuideLayout from './GuideLayout'
import { SEO_LAST_MODIFIED } from '../seo/pageSeo'

interface InfoPageLayoutProps {
  page: 'privacy' | 'terms'
  sections: readonly string[]
}

const InfoPageLayout = ({ page, sections }: InfoPageLayoutProps) => {
  const { t } = useTranslation()
  const related = page === 'privacy' ? 'terms' : 'privacy'
  const title = (key: string) => t(`${page}.sections.${key}.title`)
  return (
    <GuideLayout>
      <header className="help-title">
        <h1>{t(`${page}.title`)}</h1>
        <p>{t(`${page}.intro`)}</p>
        <time dateTime={SEO_LAST_MODIFIED}>{t(`${page}.updated`, { date: SEO_LAST_MODIFIED })}</time>
      </header>
      <div className="help-grid">
        <nav aria-label={t(`${page}.title`)}>
          {sections.map((key, i) => (
            <a key={key} href={'#' + key}><span>{String(i + 1).padStart(2, '0')}</span>{title(key)}</a>
          ))}
        </nav>
        <article>
          {sections.map((key, i) => (
            <section key={key} id={key}>
              <h2><span>{String(i + 1).padStart(2, '0')}</span>{title(key)}</h2>
              <p className="whitespace-pre-line">{t(`${page}.sections.${key}.body`)}</p>
              {key === 'contact' && (
                <a className="guide-text-link" href="https://github.com/daoyuly/markdowntopdf/issues"
                  target="_blank" rel="noopener noreferrer">GitHub Issues ↗</a>
              )}
              {key === 'privacy' && <Link to="/privacy" className="guide-text-link">{t('privacy.link')}</Link>}
              {key === 'localData' && <Link to="/help#backup" className="guide-text-link">{t('help.localData.title')}</Link>}
            </section>
          ))}
          <Link to={'/' + related} className="guide-text-link">{t(related + '.link')}</Link>
          <Link to="/help" className="guide-text-link">{t('help.title')}</Link>
        </article>
      </div>
    </GuideLayout>
  )
}

export default InfoPageLayout
