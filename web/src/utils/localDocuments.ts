export interface LocalDocument {
  id: string
  title: string
  content: string
  /** Hash of the original share URL, never the decryption key. */
  shareFingerprint?: string
  createdAt: number
  updatedAt: number
}

export interface LocalWorkspace {
  documents: LocalDocument[]
  activeDocumentId: string
}

/** Versioned localStorage key for the workspace (document list + active doc). */
export const WORKSPACE_STORAGE_KEY = 'mdp_workspace_v1'
export const WORKSPACE_VERSION = 1
export const DEFAULT_DOCUMENT_TITLE = '未命名文档'

export const createDocumentId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export const createLocalDocument = (
  options: { title?: string; content?: string; id?: string; now?: number } = {}
): LocalDocument => {
  const now = options.now ?? Date.now()
  const title = options.title?.trim() ? options.title : DEFAULT_DOCUMENT_TITLE
  return {
    id: options.id ?? createDocumentId(),
    title,
    content: options.content ?? '',
    createdAt: now,
    updatedAt: now,
  }
}

/** Find the first free name in the 「未命名文档」, 「未命名文档 2」, ... sequence. */
export const nextUntitledTitle = (
  titles: Iterable<string>,
  base: string = DEFAULT_DOCUMENT_TITLE
): string => {
  const used = new Set(Array.from(titles, (title) => title.trim()))
  if (!used.has(base)) return base
  let index = 2
  while (used.has(`${base} ${index}`)) index += 1
  return `${base} ${index}`
}

const asTimestamp = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

/**
 * Turn untrusted JSON from localStorage into a safe workspace. Returns null
 * when there is no usable document, so callers can fall back to a fresh one.
 */
export const normalizeWorkspace = (value: unknown): LocalWorkspace | null => {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  if (!Array.isArray(record.documents)) return null

  const now = Date.now()
  const seen = new Set<string>()
  const documents: LocalDocument[] = []

  for (const item of record.documents) {
    if (typeof item !== 'object' || item === null) continue
    const doc = item as Record<string, unknown>
    if (typeof doc.id !== 'string' || doc.id.trim() === '' || seen.has(doc.id)) continue
    if (typeof doc.content !== 'string') continue

    seen.add(doc.id)
    documents.push({
      id: doc.id,
      ...(typeof doc.shareFingerprint === 'string' && /^[a-f0-9]{64}$/.test(doc.shareFingerprint)
        ? { shareFingerprint: doc.shareFingerprint } : {}),
      title: typeof doc.title === 'string' ? doc.title : DEFAULT_DOCUMENT_TITLE,
      content: doc.content,
      createdAt: asTimestamp(doc.createdAt, now),
      updatedAt: asTimestamp(doc.updatedAt, now),
    })
  }

  if (documents.length === 0) return null

  const storedActiveId =
    typeof record.activeDocumentId === 'string' ? record.activeDocumentId : ''
  const activeDocumentId = documents.some((doc) => doc.id === storedActiveId)
    ? storedActiveId
    : documents[0].id

  return { documents, activeDocumentId }
}

export const parseWorkspace = (raw: string | null): LocalWorkspace | null => {
  if (!raw) return null
  try {
    return normalizeWorkspace(JSON.parse(raw))
  } catch {
    return null
  }
}

export const serializeWorkspace = (workspace: LocalWorkspace): string =>
  JSON.stringify({
    version: WORKSPACE_VERSION,
    documents: workspace.documents,
    activeDocumentId: workspace.activeDocumentId,
  })

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

/** Short, locale-aware timestamp shown under each document in the sidebar. */
export const formatDocumentTime = (
  timestamp: number,
  now: number = Date.now(),
  locale: string = 'zh-CN'
): string => {
  if (!Number.isFinite(timestamp)) return ''
  const elapsed = now - timestamp
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (elapsed >= 0 && elapsed < MINUTE_MS) return relative.format(0, 'second')
  if (elapsed >= 0 && elapsed < HOUR_MS) {
    return relative.format(-Math.floor(elapsed / MINUTE_MS), 'minute')
  }

  const date = new Date(timestamp)
  const current = new Date(now)

  if (
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate()
  ) {
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  }
  if (date.getFullYear() === current.getFullYear()) {
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
    }).format(date)
  }
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date)
}

export const formatClockTime = (timestamp: number): string => {
  const date = new Date(timestamp)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
