import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import IcpFilingLink from './IcpFilingLink'

const linkClass =
  'text-xs text-gray-500 transition-colors hover:text-gray-700 hover:underline'

const FOOTER_LINKS = [
  { to: '/stats', key: 'stats.link' },
  { to: '/help', key: 'help.link' },
  { to: '/terms', key: 'terms.link' },
  { to: '/privacy', key: 'privacy.link' },
] as const

const SiteFooterLinks = () => {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col items-center gap-y-1">
      <p className="max-w-2xl px-2 text-xs leading-5 text-gray-600">{t('footer.slogan')}</p>
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
        <IcpFilingLink />
        {FOOTER_LINKS.map((link) => (
          <span key={link.to} className="inline-flex items-center gap-x-2">
            <span className="text-gray-300" aria-hidden="true">
              ·
            </span>
            <Link to={link.to} className={linkClass}>
              {t(link.key)}
            </Link>
          </span>
        ))}
      </div>
    </div>
  )
}

export default SiteFooterLinks
