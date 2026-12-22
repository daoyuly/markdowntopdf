import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import InfoPageLayout from '../components/InfoPageLayout'
import { SHOW_SITE_STATS } from '../config/features'

const QUICK_START_STEPS = ['step1', 'step2', 'step3', 'step4'] as const
const FAQ_ITEMS = ['1', '2', '3', '4'] as const

const HelpPage = () => {
  const { t } = useTranslation()

  return (
    <InfoPageLayout>
      <h1 className="text-2xl font-bold text-gray-900">{t('help.title')}</h1>
      <p className="mt-2 text-sm text-gray-500">{t('help.intro')}</p>

      <div className="mt-6 space-y-6">
        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-gray-900">
            {t('help.quickStart.title')}
          </h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-gray-700">
            {QUICK_START_STEPS.map((step) => (
              <li key={step}>{t(`help.quickStart.${step}`)}</li>
            ))}
          </ol>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-gray-900">
            {t('help.localData.title')}
          </h2>
          <div className="mt-3 space-y-2 text-sm leading-6 text-gray-700">
            <p>{t('help.localData.paragraph1')}</p>
            <p>{t('help.localData.paragraph2')}</p>
            <p>{t('help.localData.paragraph3')}</p>
          </div>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-gray-900">
            {t('help.security.title')}
          </h2>
          <div className="mt-3 space-y-2 text-sm leading-6 text-gray-700">
            <p>{t('help.security.sanitize')}</p>
            <p>{t('help.security.privacy')}</p>
            <p>{t('help.security.account')}</p>
            <p>{t('help.security.pdf')}</p>
          </div>
          {SHOW_SITE_STATS && (
            <Link
              to="/stats"
              className="mt-3 inline-block text-sm font-medium text-blue-600 hover:underline"
            >
              {t('stats.link')} →
            </Link>
          )}
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-gray-900">
            {t('help.faq.title')}
          </h2>
          <dl className="mt-3 space-y-4 text-sm leading-6">
            {FAQ_ITEMS.map((item) => (
              <div key={item}>
                <dt className="font-medium text-gray-900">
                  {t(`help.faq.q${item}`)}
                </dt>
                <dd className="mt-1 text-gray-700">
                  {t(`help.faq.a${item}`)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </InfoPageLayout>
  )
}

export default HelpPage
