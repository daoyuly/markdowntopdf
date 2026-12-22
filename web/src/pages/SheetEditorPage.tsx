import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Copy, ExternalLink, Trash2 } from 'lucide-react'
import SheetCanvas, { type SheetCanvasApi } from '../components/SheetCanvas'
import {
  initializeSheetStore,
  SheetRevisionConflictError,
  useSheetStore,
} from '../stores/sheetStore'
import { useEditorStore } from '../stores/editorStore'
import { countSheetBlockReferences, createSheetBlock } from '../utils/sheetBlocks'
import type { SheetDocument, SheetPreview } from '../utils/sheetModel'
import type { IWorkbookData } from '@univerjs/core'
import { formatClockTime } from '../utils/localDocuments'

type SaveState = 'saved' | 'saving' | 'error'
type PendingSave = { snapshot: IWorkbookData; preview: SheetPreview }

interface SheetEditorScreenProps {
  initialDoc: SheetDocument
  onReload: () => void
}

const SheetEditorScreen = ({ initialDoc, onReload }: SheetEditorScreenProps) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const sheetId = initialDoc.id
  const initialSnapshotRef = useRef(initialDoc.snapshot)
  const apiRef = useRef<SheetCanvasApi | null>(null)
  const baseRevisionRef = useRef(initialDoc.revision)
  const pendingRef = useRef<PendingSave | null>(null)
  const savingRef = useRef(false)
  const conflictRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [savedAt, setSavedAt] = useState(initialDoc.updatedAt)
  const [conflict, setConflict] = useState(false)
  const [stale, setStale] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<number | null>(null)
  const currentDoc = useSheetStore((state) => state.docs[sheetId])

  const showNotice = useCallback((message: string) => {
    setNotice(message)
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 5000)
  }, [])

  useEffect(
    () => () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    },
    []
  )

  const flush = useCallback(async () => {
    if (conflictRef.current) return
    if (savingRef.current) return
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (!pendingRef.current) return

    savingRef.current = true
    setSaveState('saving')
    try {
      while (pendingRef.current && !conflictRef.current) {
        const pending = pendingRef.current
        pendingRef.current = null
        const next = await useSheetStore
          .getState()
          .saveSheet(sheetId, pending.snapshot, pending.preview, baseRevisionRef.current)
        baseRevisionRef.current = next.revision
        setStale(false)
        setSavedAt(next.updatedAt)
        setSaveState('saved')
      }
    } catch (error) {
      if (error instanceof SheetRevisionConflictError) {
        conflictRef.current = true
        setConflict(true)
      } else {
        console.error('Failed to save the sheet:', error)
        setSaveState('error')
      }
    } finally {
      savingRef.current = false
      if (pendingRef.current && !conflictRef.current) {
        // Changes arrived while the previous write was in flight.
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null
          void flush()
        }, 50)
      }
    }
  }, [sheetId])

  const scheduleFlush = useCallback(() => {
    if (conflictRef.current) return
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      void flush()
    }, 450)
  }, [flush])

  const handleChange = useCallback(
    (snapshot: IWorkbookData, preview: SheetPreview) => {
      if (conflictRef.current) return
      pendingRef.current = { snapshot, preview }
      setSaveState('saving')
      scheduleFlush()
    },
    [scheduleFlush]
  )

  useEffect(() => {
    const handlePageHide = () => {
      void flush()
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') void flush()
    }
    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibility)
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      void flush()
    }
  }, [flush])

  useEffect(() => {
    if (!currentDoc) return
    if (!conflictRef.current && currentDoc.revision !== baseRevisionRef.current) {
      setStale(true)
    }
  }, [currentDoc])

  const handleTitleCommit = async (value: string) => {
    const nextTitle = value.trim()
    if (!nextTitle || nextTitle === (currentDoc?.title ?? initialDoc.title)) return
    try {
      await flush()
      if (conflictRef.current) return
      const next = await useSheetStore.getState().renameSheet(sheetId, nextTitle)
      baseRevisionRef.current = next.revision
      setStale(false)
      setSavedAt(next.updatedAt)
      setSaveState('saved')
    } catch (error) {
      if (error instanceof SheetRevisionConflictError) {
        conflictRef.current = true
        setConflict(true)
      } else {
        setSaveState('error')
      }
    }
  }

  const handleCopyReference = async () => {
    const doc = useSheetStore.getState().docs[sheetId] ?? initialDoc
    const block = createSheetBlock(sheetId, {
      rows: doc.preview.rows,
      alignments: doc.preview.alignments,
    })
    try {
      await navigator.clipboard.writeText(block)
      showNotice(t('sheets.referenceCopied'))
    } catch (error) {
      console.error('Could not copy the sheet reference:', error)
      showNotice(t('sheets.copyFailed'))
    }
  }

  const handleDelete = async () => {
    const refs = useEditorStore
      .getState()
      .documents.reduce((count, document) => count + countSheetBlockReferences(document.content, sheetId), 0)
    const title = currentDoc?.title ?? initialDoc.title
    const message =
      refs > 0
        ? t('sheets.deleteReferenced', { title, count: refs })
        : t('sheets.deleteConfirm', { title })
    if (!window.confirm(message)) return
    try {
      await useSheetStore.getState().deleteSheet(sheetId)
      navigate('/sheets')
    } catch (error) {
      console.error('Failed to delete the sheet:', error)
      showNotice(t('sheets.deleteFailed'))
    }
  }

  const reload = async () => {
    await useSheetStore.getState().refreshSheet(sheetId)
    onReload()
  }

  return (
    <div className="flex h-screen flex-col bg-gray-50" data-testid="sheet-editor-page">
      <header className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-3 py-2 shadow-sm">
        <Link
          to="/sheets"
          className="rounded p-2 text-gray-600 hover:bg-gray-100"
          aria-label={t('sheets.backToList')}
          title={t('sheets.backToList')}
        >
          <ArrowLeft size={18} />
        </Link>
        <input
          type="text"
          defaultValue={initialDoc.title}
          aria-label={t('sheets.titleLabel')}
          data-testid="sheet-title-input"
          onBlur={(event) => void handleTitleCommit(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
          className="min-w-0 max-w-xs flex-1 rounded border-b border-transparent bg-transparent px-1 py-1 text-base font-semibold text-gray-900 focus:border-gray-300 focus:outline-none"
        />
        <span
          role="status"
          aria-live="polite"
          data-testid="sheet-save-status"
          className={`text-xs ${
            saveState === 'error' ? 'text-red-600' : saveState === 'saving' ? 'text-gray-500' : 'text-green-700'
          }`}
        >
          {saveState === 'saving'
            ? t('sheets.saving')
            : saveState === 'error'
              ? t('sheets.saveFailed')
              : t('sheets.savedAt', { time: formatClockTime(savedAt) })}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyReference()}
            className="btn-secondary text-xs"
            title={t('sheets.copyReference')}
          >
            <Copy size={14} />
            <span className="hidden sm:inline">{t('sheets.copyReference')}</span>
          </button>
          <Link to="/" className="btn-secondary text-xs" title={t('sheets.backToEditor')}>
            <ExternalLink size={14} />
            <span className="hidden sm:inline">{t('sheets.backToEditor')}</span>
          </Link>
          <button
            type="button"
            onClick={() => void handleDelete()}
            className="btn-secondary text-xs text-red-700 hover:bg-red-50"
            title={t('sheets.delete')}
            aria-label={t('sheets.delete')}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </header>

      {conflict && (
        <div role="alert" className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          <span className="min-w-0 flex-1">{t('sheets.conflictDescription')}</span>
          <button
            type="button"
            onClick={() => void reload()}
            className="rounded border border-amber-400 bg-white px-2 py-1 text-xs font-medium"
          >
            {t('sheets.reloadLatest')}
          </button>
        </div>
      )}
      {!conflict && stale && (
        <div role="status" className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900">
          <span className="min-w-0 flex-1">{t('sheets.updatedInOtherTab')}</span>
          <button
            type="button"
            onClick={() => void reload()}
            className="rounded border border-blue-400 bg-white px-2 py-1 text-xs font-medium"
          >
            {t('sheets.reloadLatest')}
          </button>
        </div>
      )}

      <main className="min-h-0 flex-1" data-testid="sheet-canvas-host">
        <SheetCanvas
          initialWorkbook={initialSnapshotRef.current}
          onChange={handleChange}
          onReady={(api) => {
            apiRef.current = api
          }}
        />
      </main>

      {notice && (
        <div role="status" className="fixed bottom-4 right-4 z-[80] max-w-sm rounded-md bg-gray-800 px-3 py-2 text-sm text-white shadow-lg">
          {notice}
        </div>
      )}
    </div>
  )
}

const SheetEditorPage = () => {
  const { sheetId = '' } = useParams<{ sheetId: string }>()
  const { t } = useTranslation()
  const [reloadToken, setReloadToken] = useState(0)
  const loaded = useSheetStore((state) => state.loaded)
  const loadError = useSheetStore((state) => state.loadError)
  const doc = useSheetStore((state) => state.docs[sheetId])

  useEffect(() => {
    void initializeSheetStore()
  }, [])

  if (!loaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 text-sm text-gray-600">
        {t('sheets.loading')}
      </div>
    )
  }

  if (!doc) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gray-50 p-6 text-center">
        <p className="text-base font-medium text-gray-800">{t('sheets.notFound')}</p>
        {loadError && <p className="text-sm text-red-600">{t('sheets.loadError')}</p>}
        <Link to="/sheets" className="text-sm text-blue-600 underline">
          {t('sheets.backToList')}
        </Link>
      </div>
    )
  }

  return (
    <SheetEditorScreen
      key={`${sheetId}:${reloadToken}`}
      initialDoc={doc}
      onReload={() => setReloadToken((value) => value + 1)}
    />
  )
}

export default SheetEditorPage
