import { useEffect, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { MountainMark } from './EditorLayout'
import LanguageSwitcher from './LanguageSwitcher'
import SiteFooter from './SiteFooter'

export default function GuideLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname, hash])

  return (
    <div className="guide">
      <header className="guide-bar">
        <Link to="/about" className="guide-logo" dir="ltr" aria-label="Markdown to PDF">
          <MountainMark />
          <span>Markdown <i>to</i> PDF</span>
        </Link>
        <nav>
          <NavLink to="/about">{t('brand.link')}</NavLink>
          <NavLink to="/help">{t('help.link')}</NavLink>
          <LanguageSwitcher />
          <Link className="guide-action" to="/">{t('brand.start')}</Link>
        </nav>
      </header>
      <main>{children}</main>
      <SiteFooter />
    </div>
  )
}
