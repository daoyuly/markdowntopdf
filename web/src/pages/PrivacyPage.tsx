import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import InfoPageLayout from '../components/InfoPageLayout'

const PRIVACY_SECTIONS = [
  'browserData',
  'account',
  'statistics',
  'thirdParty',
  'use',
  'sharing',
  'retention',
  'rights',
  'updates',
  'contact',
] as const

const PRIVACY_DATE = '2026-12-22'

const PrivacyPage = () => {
  const { t } = useTranslation()

  return (
    <InfoPageLayout>
      <h1 className="text-2xl font-bold text-gray-900">{t('privacy.title')}</h1>
      <p className="mt-2 text-sm leading-6 text-gray-700">{t('privacy.intro')}</p>
      <p className="mt-2 text-xs text-gray-500">
        {t('privacy.updated', { date: PRIVACY_DATE })}
      </p>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-gray-700">
        <Link to="/terms" className="font-medium text-blue-600 hover:underline">
          {t('terms.link')}
        </Link>
        <span className="text-gray-300" aria-hidden="true">·</span>
        <Link to="/help" className="font-medium text-blue-600 hover:underline">
          {t('help.link')}
        </Link>
      </p>

      <div className="mt-6 space-y-5">
        {PRIVACY_SECTIONS.map((section) => (
          <section
            key={section}
            className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-lg font-semibold text-gray-900">
              {t(`privacy.sections.${section}.title`)}
            </h2>
            <p className="mt-2 text-sm leading-6 text-gray-700">
              {t(`privacy.sections.${section}.body`)}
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

export default PrivacyPage
