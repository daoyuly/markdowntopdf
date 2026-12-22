import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import SheetCanvas, { type SheetCanvasApi } from './SheetCanvas'
import type { GfmTable, GfmTableAlignment } from '../utils/gfmTables'
import { buildGfmTableWorkbook, trimGfmTableData } from '../utils/gfmTableWorkbook'
import type { IWorkbookData } from '@univerjs/core'

interface GfmTableEditorModalProps {
  table: GfmTable
  onCancel: () => void
  onSave: (rows: string[][], alignments: GfmTableAlignment[]) => void
}

const hasFormulaOrMerge = (snapshot: IWorkbookData): boolean => {
  for (const sheet of Object.values(snapshot.sheets ?? {})) {
    if ((sheet.mergeData?.length ?? 0) > 0) return true
    const cellRows = Object.values(sheet.cellData ?? {}) as Array<
      Record<string, { f?: unknown; p?: unknown } | null | undefined>
    >
    for (const row of cellRows) {
      for (const cell of Object.values(row ?? {})) {
        if (cell && (cell.f || cell.p)) return true
      }
    }
  }
  return false
}

/**
 * Editor for an existing GFM table. It intentionally loads Univer only when
 * opened; the surrounding document never imports the spreadsheet engine.
 */
const GfmTableEditorModal = ({ table, onCancel, onSave }: GfmTableEditorModalProps) => {
  const { t } = useTranslation()
  const apiRef = useRef<SheetCanvasApi | null>(null)
  const [error, setError] = useState<string | null>(null)
  const initialWorkbook = useMemo(
    () => buildGfmTableWorkbook(table.rows, table.alignments),
    [table]
  )

  const handleSave = () => {
    const api = apiRef.current
    if (!api) return
    const gfm = api.getGfmData()
    const data = trimGfmTableData(gfm.rows, gfm.alignments)
    if (data.rows.every((row) => row.every((cell) => cell.trim() === ''))) {
      setError(t('sheets.gfmEmpty'))
      return
    }
    if (hasFormulaOrMerge(api.getSnapshot())) {
      if (!window.confirm(t('sheets.gfmUnsupportedConfirm'))) return
    }
    onSave(data.rows, data.alignments)
  }

  return (
    <div
      className="fixed inset-0 z-[110] flex flex-col bg-white"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gfm-table-editor-title"
      data-testid="gfm-table-editor"
    >
      <header className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-gray-200 px-4 py-2 shadow-sm">
        <div className="min-w-0 flex-1">
          <h2 id="gfm-table-editor-title" className="text-base font-semibold text-gray-900">
            {t('sheets.gfmEditTitle')}
          </h2>
          <p className="text-xs leading-snug text-gray-500">{t('sheets.gfmEditHint')}</p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100"
        >
          {t('common.close')}
        </button>
        <button
          type="button"
          onClick={handleSave}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500"
        >
          {t('sheets.gfmSave')}
        </button>
      </header>
      {error && (
        <p role="alert" className="flex-shrink-0 border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="min-h-0 flex-1">
        <SheetCanvas
          initialWorkbook={initialWorkbook}
          onReady={(api) => {
            apiRef.current = api
          }}
        />
      </div>
    </div>
  )
}

export default GfmTableEditorModal
