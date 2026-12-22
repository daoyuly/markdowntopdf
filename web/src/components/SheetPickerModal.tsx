import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FilePlus2, FileSpreadsheet, X } from 'lucide-react'
import { initializeSheetStore, useSheetStore } from '../stores/sheetStore'
import { formatDocumentTime } from '../utils/localDocuments'
import { getLanguageInfo } from '../i18n/config'

interface SheetPickerModalProps {
  onClose: () => void
  onInsert: (sheetId: string) => void
}

/** Insert picker: only lists local SheetDocs and never imports Univer. */
const SheetPickerModal = ({ onClose, onInsert }: SheetPickerModalProps) => {
  const { t, i18n } = useTranslation()
  const docs = useSheetStore((state) => state.docs)
  const loading = useSheetStore((state) => state.loading)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const locale = getLanguageInfo(i18n.resolvedLanguage ?? i18n.language).locale
  const sorted = useMemo(
    () => Object.values(docs).sort((a, b) => b.updatedAt - a.updatedAt),
    [docs]
  )

  useEffect(() => {
    void initializeSheetStore()
  }, [])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  const handleCreate = async () => {
    if (creating) return
    setCreating(true)
    setError(null)
    try {
      const doc = await useSheetStore.getState().createSheet({ title: t('sheets.untitled') })
      onInsert(doc.id)
    } catch (createError) {
      console.error('Failed to create a sheet:', createError)
      setError(t('sheets.createFailed'))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-picker-title"
        className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-lg bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
        data-testid="sheet-picker"
      >
        <div className="flex items-start gap-2 border-b border-gray-200 p-4">
          <div className="min-w-0 flex-1">
            <h2 id="sheet-picker-title" className="text-base font-semibold text-gray-900">
              {t('sheets.insertTitle')}
            </h2>
            <p className="mt-1 text-xs text-gray-500">{t('sheets.insertDescription')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="rounded p-1.5 text-gray-500 hover:bg-gray-100"
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {loading && sorted.length === 0 ? (
            <p className="p-3 text-sm text-gray-500">{t('sheets.loading')}</p>
          ) : sorted.length === 0 ? (
            <div className="p-3 text-sm text-gray-600">
              <p>{t('sheets.insertEmpty')}</p>
              <Link
                to="/sheets"
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-blue-600 underline"
                onClick={onClose}
              >
                <FilePlus2 size={14} />
                {t('sheets.manage')}
              </Link>
            </div>
          ) : (
            <ul className="space-y-1">
              {sorted.map((doc) => (
                <li key={doc.id}>
                  <button
                    type="button"
                    onClick={() => onInsert(doc.id)}
                    className="flex w-full items-start gap-2 rounded-md px-3 py-2 text-left hover:bg-gray-100"
                  >
                    <FileSpreadsheet size={16} className="mt-0.5 flex-shrink-0 text-emerald-700" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-gray-800">{doc.title}</span>
                      <span className="block text-xs text-gray-500">
                        {doc.preview.range} · {formatDocumentTime(doc.updatedAt, Date.now(), locale)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 p-3">
          <Link
            to="/sheets"
            target="_blank"
            rel="noreferrer"
            className="text-xs text-blue-600 underline"
            onClick={onClose}
          >
            {t('sheets.manage')}
          </Link>
          <div className="flex items-center gap-3">
            <p className="text-[11px] text-gray-500">{t('sheets.localOnly')}</p>
            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={creating}
              className="btn-primary text-xs"
            >
              <FilePlus2 size={14} />
              {t('sheets.newSheet')}
            </button>
          </div>
        </div>
        {error && (
          <p role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}

export default SheetPickerModal
