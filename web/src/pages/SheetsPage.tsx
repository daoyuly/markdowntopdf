import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Copy, FilePlus2, FileSpreadsheet, Trash2 } from 'lucide-react'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { initializeSheetStore, useSheetStore } from '../stores/sheetStore'
import { useEditorStore } from '../stores/editorStore'
import { getLanguageInfo } from '../i18n/config'
import { formatDocumentTime } from '../utils/localDocuments'
import { countSheetBlockReferences, createSheetBlock } from '../utils/sheetBlocks'

const SheetsPage = () => {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const docs = useSheetStore((state) => state.docs)
  const loaded = useSheetStore((state) => state.loaded)
  const loadError = useSheetStore((state) => state.loadError)
  const documents = useEditorStore((state) => state.documents)
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<number | null>(null)
  const locale = getLanguageInfo(i18n.resolvedLanguage ?? i18n.language).locale

  useEffect(() => {
    void initializeSheetStore()
  }, [])

  useEffect(
    () => () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    },
    []
  )

  const showNotice = (message: string) => {
    setNotice(message)
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 5000)
  }

  const sorted = useMemo(
    () => Object.values(docs).sort((a, b) => b.updatedAt - a.updatedAt),
    [docs]
  )

  const referenceCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const sheet of sorted) {
      counts[sheet.id] = documents.reduce(
        (count, document) => count + countSheetBlockReferences(document.content, sheet.id),
        0
      )
    }
    return counts
  }, [documents, sorted])

  const handleCreate = async () => {
    if (creating) return
    setCreating(true)
    try {
      const doc = await useSheetStore.getState().createSheet({ title: t('sheets.untitled') })
      navigate(`/sheets/${doc.id}`)
    } catch (error) {
      console.error('Failed to create a sheet:', error)
      showNotice(t('sheets.createFailed'))
    } finally {
      setCreating(false)
    }
  }

  const handleCopyReference = async (id: string) => {
    const doc = useSheetStore.getState().docs[id]
    if (!doc) return
    const block = createSheetBlock(id, {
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

  const handleDelete = async (id: string) => {
    const doc = useSheetStore.getState().docs[id]
    if (!doc) return
    const count = referenceCounts[id] ?? 0
    const message =
      count > 0
        ? t('sheets.deleteReferenced', { title: doc.title, count })
        : t('sheets.deleteConfirm', { title: doc.title })
    if (!window.confirm(message)) return
    try {
      await useSheetStore.getState().deleteSheet(id)
    } catch (error) {
      console.error('Failed to delete the sheet:', error)
      showNotice(t('sheets.deleteFailed'))
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-12">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-2 px-4 py-3">
          <Link
            to="/"
            className="rounded p-2 text-gray-600 hover:bg-gray-100"
            aria-label={t('sheets.backToEditor')}
            title={t('sheets.backToEditor')}
          >
            <ArrowLeft size={18} />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-gray-900">{t('sheets.title')}</h1>
            <p className="text-xs text-gray-500">{t('sheets.subtitle')}</p>
          </div>
          <LanguageSwitcher />
          <button
            type="button"
            onClick={() => void handleCreate()}
            disabled={creating}
            className="btn-primary"
          >
            <FilePlus2 size={16} />
            {t('sheets.newSheet')}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        {!loaded ? (
          <p className="py-12 text-center text-sm text-gray-500">{t('sheets.loading')}</p>
        ) : loadError ? (
          <p role="alert" className="py-12 text-center text-sm text-red-600">
            {t('sheets.loadError')}
          </p>
        ) : sorted.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
            <FileSpreadsheet size={32} className="mx-auto text-gray-400" aria-hidden="true" />
            <p className="mt-3 text-base font-medium text-gray-800">{t('sheets.emptyTitle')}</p>
            <p className="mt-1 text-sm text-gray-500">{t('sheets.emptyDescription')}</p>
            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={creating}
              className="btn-primary mt-4"
            >
              <FilePlus2 size={16} />
              {t('sheets.newSheet')}
            </button>
          </div>
        ) : (
          <ul className="space-y-2" data-testid="sheet-list">
            {sorted.map((doc) => (
              <li
                key={doc.id}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-sm"
              >
                <FileSpreadsheet size={20} className="flex-shrink-0 text-emerald-700" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <Link
                    to={`/sheets/${doc.id}`}
                    className="block truncate text-sm font-semibold text-gray-900 hover:underline"
                  >
                    {doc.title}
                  </Link>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {doc.preview.range} ·{' '}
                    {formatDocumentTime(doc.updatedAt, Date.now(), locale)}
                    {referenceCounts[doc.id] > 0 &&
                      ` · ${t('sheets.referencedCount', { count: referenceCounts[doc.id] })}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyReference(doc.id)}
                  className="btn-secondary text-xs"
                  title={t('sheets.copyReference')}
                  aria-label={t('sheets.copyReference')}
                >
                  <Copy size={14} />
                  <span className="hidden sm:inline">{t('sheets.copyReference')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(doc.id)}
                  className="btn-secondary text-xs text-red-700 hover:bg-red-50"
                  title={t('sheets.delete')}
                  aria-label={t('sheets.delete')}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-5 text-center text-xs text-gray-500">{t('sheets.localOnly')}</p>
      </main>

      {notice && (
        <div role="status" className="fixed bottom-4 right-4 z-[80] max-w-sm rounded-md bg-gray-800 px-3 py-2 text-sm text-white shadow-lg">
          {notice}
        </div>
      )}
    </div>
  )
}

export default SheetsPage
