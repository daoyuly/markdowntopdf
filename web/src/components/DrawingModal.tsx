import { useCallback, useEffect, useRef, useState } from 'react'
import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { Excalidraw, exportToBlob } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/dist/types/excalidraw/types'

interface DrawingModalProps {
  documentId: string
  onInsert: (drawing: { dataUrl: string; alt: string }) => void
  onClose: () => void
}

const sceneStorageKey = (documentId: string) => `mdp_drawing_scene_v1:${documentId}`

// Excalidraw ships its own UI translations. Map the site locales it knows to
// its region-qualified codes; everything else falls back to English.
const EXCALIDRAW_LANGUAGES: Record<string, string> = {
  en: 'en',
  zh: 'zh-CN',
  'zh-TW': 'zh-TW',
  ja: 'ja-JP',
  es: 'es-ES',
  fr: 'fr-FR',
  pt: 'pt-BR',
  de: 'de-DE',
  it: 'it-IT',
  nl: 'nl-NL',
  pl: 'pl-PL',
  ru: 'ru-RU',
  uk: 'uk-UA',
  ko: 'ko-KR',
  ar: 'ar-SA',
  hi: 'hi-IN',
  id: 'id-ID',
  tr: 'tr-TR',
  vi: 'vi-VN',
  sv: 'sv-SE',
  cs: 'cs-CZ',
  he: 'he-IL',
  kk: 'kk-KZ',
}

const loadScene = (documentId: string): ExcalidrawInitialDataState | null => {
  try {
    const raw = localStorage.getItem(sceneStorageKey(documentId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as ExcalidrawInitialDataState
    if (!parsed || !Array.isArray(parsed.elements)) return null
    return parsed
  } catch {
    return null
  }
}

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

/**
 * Full-screen Excalidraw workspace. The modal is lazy-loaded from Editor so
 * the drawing toolkit never enters the initial bundle. The latest scene is
 * kept per document in localStorage, and "Insert" adds the exported drawing
 * as a PNG data URL in Markdown (works in preview, PDF export and on reload).
 */
export default function DrawingModal({ documentId, onInsert, onClose }: DrawingModalProps) {
  const { t, i18n } = useTranslation()
  const [initialData] = useState<ExcalidrawInitialDataState | null>(() => loadScene(documentId))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  const latestSceneRef = useRef<ExcalidrawInitialDataState | null>(initialData)
  const saveTimerRef = useRef<number | null>(null)

  const persistScene = useCallback(() => {
    if (!latestSceneRef.current) return
    try {
      localStorage.setItem(sceneStorageKey(documentId), JSON.stringify(latestSceneRef.current))
    } catch {
      // Drawing still works in memory; exporting is a separate action.
    }
  }, [documentId])

  const handleChange: NonNullable<ComponentProps<typeof Excalidraw>['onChange']> = useCallback(
    (elements, appState, files) => {
      latestSceneRef.current = {
        elements,
        appState: {
          viewBackgroundColor: appState.viewBackgroundColor,
          gridSize: appState.gridSize,
        },
        files,
      }
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null
        persistScene()
      }, 500)
    },
    [persistScene]
  )

  useEffect(() => () => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
    persistScene()
  }, [persistScene])

  const handleInsert = async () => {
    const api = apiRef.current
    if (!api || busy) return
    setBusy(true)
    setError('')
    try {
      const elements = api.getSceneElements().filter((element) => !element.isDeleted)
      if (elements.length === 0) {
        setError(t('drawing.empty'))
        return
      }
      const blob = await exportToBlob({
        elements,
        appState: api.getAppState(),
        files: api.getFiles(),
        mimeType: 'image/png',
        exportPadding: 16,
      })
      const dataUrl = await blobToDataUrl(blob)
      onInsert({ dataUrl, alt: t('drawing.title') })
      persistScene()
    } catch (exportError) {
      console.error('Failed to export drawing', exportError)
      setError(t('drawing.exportFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-white"
      role="dialog"
      aria-modal="true"
      aria-label={t('drawing.title')}
      data-testid="drawing-modal"
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-4 py-2 shadow-sm">
        <h2 className="text-base font-semibold text-gray-900">{t('drawing.title')}</h2>
        <p className="min-w-0 flex-1 text-xs text-gray-500">{t('drawing.hint')}</p>
        <button
          type="button"
          onClick={onClose}
          className="rounded px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100"
        >
          {t('common.close')}
        </button>
        <button
          type="button"
          onClick={handleInsert}
          disabled={busy}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60"
        >
          {busy ? `${t('drawing.insert')}…` : t('drawing.insert')}
        </button>
      </header>
      {error && (
        <div role="alert" className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <Excalidraw
          langCode={EXCALIDRAW_LANGUAGES[i18n.language] ?? 'en'}
          initialData={initialData ?? undefined}
          excalidrawAPI={(api) => {
            apiRef.current = api
          }}
          onChange={handleChange}
          autoFocus
        />
      </div>
    </div>
  )
}
