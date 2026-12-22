import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WifiOff } from 'lucide-react'

/** Small non-blocking notice while the browser has no network connection. */
const OfflineBanner = () => {
  const { t } = useTranslation()
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  )

  useEffect(() => {
    const handleOnline = () => setIsOffline(false)
    const handleOffline = () => setIsOffline(true)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  if (!isOffline) return null

  return (
    <div
      className="pointer-events-none fixed bottom-4 left-1/2 z-[110] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-gray-700 bg-gray-900 px-4 py-2 text-sm text-white shadow-lg"
      role="status"
      aria-live="polite"
      data-testid="offline-banner"
    >
      <WifiOff size={15} aria-hidden="true" className="flex-shrink-0" />
      <span>{t('offline.notice')}</span>
    </div>
  )
}

export default OfflineBanner
