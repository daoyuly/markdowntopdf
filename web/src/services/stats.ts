import { apiUrl } from './api'

export interface SiteStatsCounts {
  views: number
  visitors: number
  pdf_exports: number
  new_documents: number
}

export interface SiteDailyStats extends SiteStatsCounts {
  date: string
}

export interface SiteTopPage {
  path: string
  views: number
}

export interface SiteStatsSummary {
  generated_at: string
  days: number
  timezone: string
  totals: SiteStatsCounts
  today: SiteStatsCounts
  daily: SiteDailyStats[]
  top_pages: SiteTopPage[]
}

export const fetchSiteStats = async (days: number): Promise<SiteStatsSummary> => {
  const response = await fetch(apiUrl(`/api/stats/summary?days=${days}`), {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw new Error(`Failed to fetch site statistics (${response.status})`)
  }
  return (await response.json()) as SiteStatsSummary
}
