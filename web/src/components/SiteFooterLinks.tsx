import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import IcpFilingLink from './IcpFilingLink'
import { SHOW_SITE_STATS } from '../config/features'

const linkClass =
  'text-xs text-gray-500 transition-colors hover:text-gray-700 hover:underline'

const contactEmail = '410747380@qq.com'

export const ContactEmail = ({ className }: { className: string }) => (
  <a href={`mailto:${contactEmail}`} dir="ltr" className={className}>{contactEmail}</a>
)

const FEEDBACK_URL =
  'https://daoyuly.cn/2026/%E8%8A%A6%E8%8B%87%E4%B9%8B%E6%80%9D(2026-12-21)-%E8%83%BD%E8%AE%A9%E4%BD%A0%E7%8B%AC%E7%AB%8B%E6%80%9D%E8%80%83%E7%9A%84%E9%A2%86%E5%9C%B0/'

const ALL_FOOTER_LINKS = [
  { to: '/stats', key: 'stats.link' },
  { to: '/about', key: 'brand.link' },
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
      <span className="inline-flex items-center gap-x-2">
        <span className="text-gray-300" aria-hidden="true">
          ·
        </span>
        <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
          {t('footer.feedback')}
        </a>
      </span>
      <span className="inline-flex items-center gap-x-2">
        <span className="text-gray-300" aria-hidden="true">·</span>
        <ContactEmail className={linkClass} />
      </span>
    </div>
  )
}

export default SiteFooterLinks
