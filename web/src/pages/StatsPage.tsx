import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  Eye,
  FileDown,
  FilePlus2,
  RefreshCw,
  Users,
} from 'lucide-react'
import SiteFooterLinks from '../components/SiteFooterLinks'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { fetchSiteStats, type SiteStatsSummary } from '../services/stats'
import { formatNumber } from '../i18n/utils'

const PERIODS = [7, 30, 90]

const StatsPage = () => {
  const { t } = useTranslation()
  const [days, setDays] = useState(30)
  const [summary, setSummary] = useState<SiteStatsSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    try {
      setSummary(await fetchSiteStats(days))
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [days])

  useEffect(() => {
    void load()
  }, [load])

  const cards = summary
    ? [
        {
          key: 'views',
          label: t('stats.views'),
          Icon: Eye,
          today: summary.today.views,
          total: summary.totals.views,
        },
        {
          key: 'visitors',
          label: t('stats.visitors'),
          Icon: Users,
          today: summary.today.visitors,
          total: summary.totals.visitors,
        },
        {
          key: 'pdfExports',
          label: t('stats.pdfExports'),
          Icon: FileDown,
          today: summary.today.pdf_exports,
          total: summary.totals.pdf_exports,
        },
        {
          key: 'newDocuments',
          label: t('stats.newDocuments'),
          Icon: FilePlus2,
          today: summary.today.new_documents,
          total: summary.totals.new_documents,
        },
      ]
    : []

  const maxDailyViews = summary
    ? Math.max(1, ...summary.daily.map((day) => day.views))
    : 1
  const firstDay = summary?.daily[0]?.date ?? ''
  const lastDay = summary?.daily[summary.daily.length - 1]?.date ?? ''

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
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

      <main className="max-w-5xl mx-auto px-4 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{t('stats.title')}</h1>
            <p className="mt-1 text-sm text-gray-500">{t('stats.privacyNote')}</p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
              aria-label={t('stats.dailyTitle')}
              className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
            >
              {PERIODS.map((period) => (
                <option key={period} value={period}>
                  {t('stats.lastDays', { days: period })}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-60"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              {t('stats.refresh')}
            </button>
          </div>
        </div>

        {loading && !summary ? (
          <p className="mt-8 text-sm text-gray-500">{t('stats.loading')}</p>
        ) : failed ? (
          <div className="mt-8 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <p>{t('stats.loadFailed')}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-3 rounded-md bg-red-600 px-3 py-1.5 text-white hover:bg-red-700"
            >
              {t('stats.retry')}
            </button>
          </div>
        ) : summary ? (
          <>
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {cards.map(({ key, label, Icon, today, total }) => (
                <div key={key} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between text-sm text-gray-500">
                    <span>{label}</span>
                    <Icon size={18} className="text-gray-400" />
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-3xl font-bold text-gray-900">
                      {formatNumber(today)}
                    </span>
                    <span className="text-xs text-gray-500">{t('stats.today')}</span>
                  </div>
                  <div className="mt-1 text-xs text-gray-500">
                    {t('stats.allTime')}: {formatNumber(total)}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm lg:col-span-2">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold text-gray-900">{t('stats.dailyTitle')}</h2>
                  <span className="text-xs text-gray-500">
                    {t('stats.lastDays', { days: summary.days })}
                  </span>
                </div>
                <div
                  className="mt-4 flex h-40 items-end gap-1"
                  role="img"
                  aria-label={t('stats.dailyTitle')}
                >
                  {summary.daily.map((day) => {
                    const height = Math.max(
                      2,
                      Math.round((day.views / maxDailyViews) * 100)
                    )
                    return (
                      <div
                        key={day.date}
                        className="flex h-full min-w-0 flex-1 items-end"
                        title={`${day.date} · ${t('stats.views')}: ${day.views} · ${t(
                          'stats.visitors'
                        )}: ${day.visitors}`}
                      >
                        <div
                          className="w-full rounded-t bg-blue-500/80 hover:bg-blue-600"
                          style={{ height: `${height}%` }}
                        />
                      </div>
                    )
                  })}
                </div>
                <div className="mt-2 flex justify-between text-xs text-gray-400">
                  <span>{firstDay}</span>
                  <span>{lastDay}</span>
                </div>
              </section>

              <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                <h2 className="font-semibold text-gray-900">{t('stats.topPages')}</h2>
                {summary.top_pages.length === 0 ? (
                  <p className="mt-4 text-sm text-gray-500">{t('stats.noData')}</p>
                ) : (
                  <ol className="mt-3 space-y-2">
                    {summary.top_pages.map((page) => (
                      <li key={page.path} className="flex items-center justify-between gap-3 text-sm">
                        <code className="truncate rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-700">
                          {page.path}
                        </code>
                        <span className="flex-shrink-0 font-medium text-gray-700">
                          {formatNumber(page.views)}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
          </>
        ) : null}
      </main>

      <footer className="max-w-5xl mx-auto px-4 pb-6 text-center">
        <SiteFooterLinks />
      </footer>
    </div>
  )
}

export default StatsPage
