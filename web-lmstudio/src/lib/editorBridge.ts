import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export const EDITOR_CHANNEL_NAME = 'mdp:web-lmstudio'

export type EditorScope = 'selection' | 'document'
export type EditorApplyMode = 'replace' | 'insert'

export interface EditorHandoff {
  version: 1
  sessionId: string
  docId: string
  documentTitle: string
  document: string
  text: string
  scope: EditorScope
  from: number
  to: number
  cursor: number
  createdAt: number
}

export interface EditorContextRequestMessage {
  type: 'context.request'
  sessionId: string
  editorId: string
}

export interface EditorContextUpdateMessage {
  type: 'context.update'
  handoff: EditorHandoff
}

export interface EditorApplyMessage {
  type: 'apply'
  requestId: string
  sessionId: string
  editorId: string
  docId: string
  scope: EditorScope
  mode: EditorApplyMode
  text: string
  expected: string
  from: number
  to: number
}

export interface EditorApplyResultMessage {
  type: 'apply.result'
  requestId: string
  ok: boolean
  message: string
}

type BridgeMessage =
  | EditorContextRequestMessage
  | EditorContextUpdateMessage
  | EditorApplyMessage
  | EditorApplyResultMessage

const makeRequestId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `wlm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

function readParams(): { sessionId: string | null; editorId: string | null } {
  if (typeof window === 'undefined') return { sessionId: null, editorId: null }
  const params = new URLSearchParams(window.location.search)
  return {
    sessionId: params.get('session'),
    editorId: params.get('editor'),
  }
}

export interface EditorCollabStatus {
  sessionId: string | null
  editorId: string | null
  handoff: EditorHandoff | null
  status: 'idle' | 'connecting' | 'connected' | 'unavailable'
  refresh: () => void
  applyToEditor: (
    text: string,
    mode: EditorApplyMode,
  ) => Promise<{ ok: boolean; message: string }>
}

/**
 * Connects a web-lmstudio tab to the Markdown editor tab that opened it.
 * Context is always requested over BroadcastChannel — no document text is
 * written to storage for the handoff.
 */
export function useEditorCollab(): EditorCollabStatus {
  const params = useMemo(readParams, [])
  const [handoff, setHandoff] = useState<EditorHandoff | null>(null)
  const [status, setStatus] = useState<EditorCollabStatus['status']>(
    params.sessionId ? 'connecting' : 'idle',
  )
  const channelRef = useRef<BroadcastChannel | null>(null)
  const pendingRef = useRef(
    new Map<string, { resolve: (result: { ok: boolean; message: string }) => void; timer: number }>(),
  )

  const requestContext = useCallback(() => {
    if (!params.sessionId || !channelRef.current) return
    const message: EditorContextRequestMessage = {
      type: 'context.request',
      sessionId: params.sessionId,
      editorId: params.editorId ?? '',
    }
    channelRef.current.postMessage(message)
  }, [params.sessionId, params.editorId])

  useEffect(() => {
    if (!params.sessionId || typeof BroadcastChannel === 'undefined') {
      if (params.sessionId) setStatus('unavailable')
      return
    }
    const channel = new BroadcastChannel(EDITOR_CHANNEL_NAME)
    channelRef.current = channel
    const pending = pendingRef.current

    channel.onmessage = (event: MessageEvent<unknown>) => {
      const message = event.data as BridgeMessage | null
      if (!message || typeof message !== 'object') return
      if (message.type === 'context.update') {
        const next = message.handoff
        if (!next || next.sessionId !== params.sessionId) return
        setHandoff(next)
        setStatus('connected')
        return
      }
      if (message.type === 'apply.result') {
        const waiter = pending.get(message.requestId)
        if (!waiter) return
        window.clearTimeout(waiter.timer)
        pending.delete(message.requestId)
        waiter.resolve({ ok: message.ok, message: message.message })
      }
    }

    const retryOne = window.setTimeout(() => requestContext(), 500)
    const retryTwo = window.setTimeout(() => requestContext(), 1600)
    const giveUp = window.setTimeout(() => {
      setStatus((current) => (current === 'connected' ? current : 'unavailable'))
    }, 4000)
    requestContext()

    return () => {
      window.clearTimeout(retryOne)
      window.clearTimeout(retryTwo)
      window.clearTimeout(giveUp)
      for (const waiter of pending.values()) {
        window.clearTimeout(waiter.timer)
        waiter.resolve({ ok: false, message: '编辑器标签页已关闭。' })
      }
      pending.clear()
      channel.close()
      if (channelRef.current === channel) channelRef.current = null
    }
  }, [params.sessionId, requestContext])

  const refresh = useCallback(() => {
    if (params.sessionId) setStatus((current) => (current === 'connected' ? current : 'connecting'))
    requestContext()
  }, [params.sessionId, requestContext])

  const applyToEditor = useCallback(
    (text: string, mode: EditorApplyMode) =>
      new Promise<{ ok: boolean; message: string }>((resolve) => {
        const channel = channelRef.current
        if (!channel || !params.sessionId || !params.editorId || !handoff) {
          resolve({ ok: false, message: '未连接到编辑器。请从 Markdown 编辑器打开 web-lmstudio。' })
          return
        }
        const requestId = makeRequestId()
        const timer = window.setTimeout(() => {
          pendingRef.current.delete(requestId)
          resolve({ ok: false, message: '编辑器没有响应。请确认原来的编辑器标签页仍然打开。' })
        }, 6000)
        pendingRef.current.set(requestId, { resolve, timer })
        const message: EditorApplyMessage = {
          type: 'apply',
          requestId,
          sessionId: params.sessionId,
          editorId: params.editorId,
          docId: handoff.docId,
          scope: handoff.scope,
          mode,
          text,
          expected: handoff.text,
          from: handoff.from,
          to: handoff.to,
        }
        channel.postMessage(message)
      }),
    [handoff, params.sessionId, params.editorId],
  )

  return {
    sessionId: params.sessionId,
    editorId: params.editorId,
    handoff,
    status,
    refresh,
    applyToEditor,
  }
}
