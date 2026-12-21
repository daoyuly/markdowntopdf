import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import LanguageSwitcher from './LanguageSwitcher'
import SiteFooterLinks from './SiteFooterLinks'

interface InfoPageLayoutProps {
  children: ReactNode
}

const InfoPageLayout = ({ children }: InfoPageLayoutProps) => {
  const { t } = useTranslation()

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900"
          >
            <ArrowLeft size={16} />
            {t('stats.backHome')}
          </Link>
          <LanguageSwitcher />
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8">{children}</main>

      <footer className="max-w-4xl mx-auto px-4 pb-6 text-center">
        <SiteFooterLinks />
      </footer>
    </div>
  )
}

export default InfoPageLayout
