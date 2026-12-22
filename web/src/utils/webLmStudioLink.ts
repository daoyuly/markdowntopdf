/**
 * Two-tab text collaboration between the Markdown editor and web-lmstudio.
 *
 * The editor opens web-lmstudio with a random session id. Both tabs join the
 * same BroadcastChannel. web-lmstudio asks for the current context, and can
 * later send one of its replies back with an `apply` message. This means no
 * document text is persisted for handoff and no server is involved.
 */

export const WEB_LMSTUDIO_CHANNEL = 'mdp:web-lmstudio'

export type WebLmStudioScope = 'selection' | 'document'
export type WebLmStudioApplyMode = 'replace' | 'insert'

export interface WebLmStudioHandoff {
  version: 1
  sessionId: string
  docId: string
  documentTitle: string
  /** Full document snapshot. */
  document: string
  /** Selected text, or the entire document when scope === 'document'. */
  text: string
  scope: WebLmStudioScope
  /** Target range in the document snapshot. */
  from: number
  to: number
  cursor: number
  createdAt: number
}

export interface WebLmStudioContextRequest {
  type: 'context.request'
  sessionId: string
  editorId: string
}

export interface WebLmStudioContextUpdate {
  type: 'context.update'
  handoff: WebLmStudioHandoff
}

export interface WebLmStudioApplyMessage {
  type: 'apply'
  requestId: string
  sessionId: string
  editorId: string
  docId: string
  scope: WebLmStudioScope
  mode: WebLmStudioApplyMode
  text: string
  expected: string
  from: number
  to: number
}

export interface WebLmStudioApplyResult {
  type: 'apply.result'
  requestId: string
  ok: boolean
  message: string
}

export type WebLmStudioBridgeMessage =
  | WebLmStudioContextRequest
  | WebLmStudioContextUpdate
  | WebLmStudioApplyMessage
  | WebLmStudioApplyResult

export const WEB_LMSTUDIO_EDITOR_SESSION_KEY = 'mdp:web-lmstudio:editor-id'

/** Random identity for this editor tab, kept in sessionStorage. */
export const getWebLmStudioEditorId = (): string => {
  try {
    const existing = window.sessionStorage.getItem(WEB_LMSTUDIO_EDITOR_SESSION_KEY)
    if (existing) return existing
    const next = createWebLmStudioSessionId()
    window.sessionStorage.setItem(WEB_LMSTUDIO_EDITOR_SESSION_KEY, next)
    return next
  } catch {
    return 'ephemeral-editor'
  }
}

export const createWebLmStudioSessionId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `wlm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * URL of the standalone web-lmstudio app served from the site's public
 * directory. `baseUrl` exists so tests can exercise the URL builder without
 * needing a browser environment.
 */
export const buildWebLmStudioUrl = (
  sessionId: string,
  options: { origin?: string; baseUrl?: string; editorId?: string } = {}
): string => {
  const base = (options.baseUrl ?? (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/').replace(
    /\/?$/,
    '/'
  )
  const origin = options.origin ?? window.location.origin
  const editor = options.editorId ? `&editor=${encodeURIComponent(options.editorId)}` : ''
  return `${origin}${base}web-lmstudio/index.html?session=${encodeURIComponent(sessionId)}${editor}`
}

/**
 * Pick the text that should travel to web-lmstudio. Prefer a non-empty
 * selection; otherwise fall back to the whole document.
 */
export const chooseWebLmStudioTarget = (
  document: string,
  selection: string,
  from: number,
  to: number
): { scope: WebLmStudioScope; text: string; from: number; to: number } => {
  const trimmedSelection = selection.trim()
  if (trimmedSelection.length > 0 && to > from) {
    return { scope: 'selection', text: selection, from, to }
  }
  return { scope: 'document', text: document, from: 0, to: document.length }
}

export const isWebLmStudioBridgeMessage = (value: unknown): value is WebLmStudioBridgeMessage => {
  if (!value || typeof value !== 'object') return false
  const type = (value as { type?: unknown }).type
  return (
    type === 'context.request' ||
    type === 'context.update' ||
    type === 'apply' ||
    type === 'apply.result'
  )
}
