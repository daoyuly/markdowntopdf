import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import InfoPageLayout from '../components/InfoPageLayout'

const TERMS_SECTIONS = [
  'service',
  'account',
  'use',
  'content',
  'localData',
  'privacy',
  'disclaimer',
  'changes',
  'law',
  'contact',
] as const

const TERMS_DATE = '2026-12-22'

const TermsPage = () => {
  const { t } = useTranslation()

  return (
    <InfoPageLayout>
      <h1 className="text-2xl font-bold text-gray-900">{t('terms.title')}</h1>
      <p className="mt-2 text-sm leading-6 text-gray-700">{t('terms.intro')}</p>
      <p className="mt-2 text-xs text-gray-500">
        {t('terms.updated', { date: TERMS_DATE })}
      </p>
      <p className="mt-3 text-sm text-gray-700">
        {t('terms.helpNote')}{' '}
        <Link to="/help" className="font-medium text-blue-600 hover:underline">
          {t('help.link')}
        </Link>
      </p>

      <div className="mt-6 space-y-5">
        {TERMS_SECTIONS.map((section) => (
          <section
            key={section}
            className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-lg font-semibold text-gray-900">
              {t(`terms.sections.${section}.title`)}
            </h2>
            <p className="mt-2 text-sm leading-6 text-gray-700">
              {t(`terms.sections.${section}.body`)}
              {section === 'contact' && (
                <>
                  {' '}
                  <a
                    href="https://github.com/daoyuly/markdowntopdf/issues"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-blue-600 break-all hover:underline"
                  >
                    github.com/daoyuly/markdowntopdf
                  </a>
                </>
              )}
            </p>
          </section>
        ))}
      </div>
    </InfoPageLayout>
  )
}

export default TermsPage
