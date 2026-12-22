import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import IcpFilingLink from './IcpFilingLink'
import { SHOW_SITE_STATS } from '../config/features'

const linkClass =
  'text-xs text-gray-500 transition-colors hover:text-gray-700 hover:underline'

const ALL_FOOTER_LINKS = [
  { to: '/stats', key: 'stats.link' },
  { to: '/help', key: 'help.link' },
  { to: '/terms', key: 'terms.link' },
  { to: '/privacy', key: 'privacy.link' },
] as const

const FOOTER_LINKS = ALL_FOOTER_LINKS.filter(
  (link) => SHOW_SITE_STATS || link.to !== '/stats'
)

const SiteFooterLinks = () => {
  const { t } = useTranslation()

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs leading-5">
      <span className="px-1 text-gray-600">{t('footer.slogan')}</span>
      <span className="text-gray-300" aria-hidden="true">
        ·
      </span>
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
  )
}

export default SiteFooterLinks
