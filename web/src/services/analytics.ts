import { apiUrl } from './api'

export type StatEventName = 'page_view' | 'pdf_export' | 'new_document'

const VISITOR_ID_KEY = 'mdp_visitor_id'
let memoryVisitorId: string | null = null

const createVisitorId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

const getVisitorId = (): string => {
  if (memoryVisitorId) return memoryVisitorId
  try {
    const saved = window.localStorage.getItem(VISITOR_ID_KEY)
    if (saved) {
      memoryVisitorId = saved
      return saved
    }
    const created = createVisitorId()
    window.localStorage.setItem(VISITOR_ID_KEY, created)
    memoryVisitorId = created
    return created
  } catch {
    memoryVisitorId = memoryVisitorId ?? createVisitorId()
    return memoryVisitorId
  }
}

const isDoNotTrackEnabled = (): boolean => {
  if (typeof navigator === 'undefined') return false
  const navigatorWithDnt = navigator as Navigator & { doNotTrack?: string | null }
  const windowWithDnt = window as Window & { doNotTrack?: string | null }
  return navigatorWithDnt.doNotTrack === '1' || windowWithDnt.doNotTrack === '1'
}

/**
 * Send one anonymous, first-party statistics event.
 * Statistics must never affect editing, preview, or PDF export.
 */
export const trackStatEvent = (event: StatEventName, path?: string): void => {
  if (typeof window === 'undefined' || isDoNotTrackEnabled()) return

  try {
    const payload = JSON.stringify({
      event,
      path: path ?? window.location.pathname,
      visitor_id: getVisitorId(),
    })
    const url = apiUrl('/api/stats/events')

    if (typeof navigator.sendBeacon === 'function') {
      const body = new Blob([payload], { type: 'application/json' })
      if (navigator.sendBeacon(url, body)) return
    }

    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {
      // best effort only
    })
  } catch {
    // best effort only
  }
}

type BaiduAnalyticsQueue = {
  push: (command: unknown[]) => void
}

let lastBaiduPath: string | null = null

/**
 * Baidu Analytics is an SPA, so route changes must be reported manually.
 * The inline loader turns off auto pageviews and only loads on the production
 * hosts without Do Not Track. This helper is a safe no-op everywhere else.
 */
export const trackBaiduPageview = (path: string): void => {
  if (typeof window === 'undefined' || isDoNotTrackEnabled()) return
  const hmt = (window as Window & { _hmt?: BaiduAnalyticsQueue })._hmt
  if (!hmt || typeof hmt.push !== 'function' || path === lastBaiduPath) return
  lastBaiduPath = path
  hmt.push(['_trackPageview', path])
}
