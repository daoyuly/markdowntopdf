import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SheetCanvasApi } from './SheetCanvas'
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
const WorkbookEditor = ({ table, onCancel, onSave }: GfmTableEditorModalProps) => {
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
          className="rounded bg-[#315749] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#254438]"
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
        <Suspense fallback={<p>{t('sheets.canvasLoading')}</p>}>
          <SheetCanvas
            initialWorkbook={initialWorkbook}
            onReady={(api) => {
              apiRef.current = api
            }}
          />
        </Suspense>
      </div>
    </div>
  )
}

const SheetCanvas = lazy(() => import('./SheetCanvas'))

const GfmTableEditorModal = (props: GfmTableEditorModalProps) => {
  const { table, onCancel, onSave } = props
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const [rows, setRows] = useState(table.rows)
  const [advanced, setAdvanced] = useState(!table.compact || rows.length * table.alignments.length > 1000)
  const width = rows[0].length
  const editedTable = useMemo(() => ({
    ...table,
    rows,
    alignments: rows[0].map((_, i) => table.alignments[i] ?? 'none'),
  }), [rows, table])
  const rowName = t('editor.row')
  const columnName = t('editor.column')

  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    node?.querySelector('input')?.focus()
    return () => node?.close()
  }, [advanced])

  if (advanced) return <WorkbookEditor {...props} table={editedTable} />

  const controls = [
    { label: '+ ' + rowName, run: () => setRows([...rows, Array(width).fill('')]) },
    { label: '− ' + rowName, disabled: rows.length < 2 || rows[rows.length - 1].some(Boolean),
      run: () => setRows(rows.slice(0, -1)) },
    { label: '+ ' + columnName, run: () => setRows(rows.map(row => [...row, ''])) },
    { label: '− ' + columnName, disabled: width < 2 || rows.some(row => row[width - 1]),
      run: () => setRows(rows.map(row => row.slice(0, -1))) },
  ]

  return (
    <dialog
      ref={dialog}
      className="m-auto w-[min(720px,94vw)] rounded-xl bg-[#faf9f4] p-4 text-[#233831] shadow-xl backdrop:bg-[#142e2855] sm:p-6"
      aria-labelledby="gfm-table-editor-title"
      data-testid="gfm-table-editor"
      onCancel={onCancel}
    >
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 id="gfm-table-editor-title" className="font-serif text-xl font-semibold">
          {t('editor.table')} <span className="ml-2 text-sm font-normal">{rows.length} × {width}</span>
        </h2>
        <div className="flex flex-wrap gap-1">
          {controls.map(({ label, disabled, run }) => (
            <button key={label} type="button" disabled={disabled} onClick={run}
              className="rounded-md border border-[#d4d8ce] px-3 py-2 text-sm hover:bg-[#e5ece3] disabled:opacity-40">
              {label}
            </button>
          ))}
        </div>
      </header>
      <div className="max-h-[50dvh] overflow-auto rounded-md border border-[#d4d8ce]">
        <table className="w-full border-collapse bg-white text-base">
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className={r ? '' : 'bg-[#e5ece3] font-semibold'}>
                {row.map((cell, c) => (
                  <td key={c} className="border border-[#d4d8ce] p-0">
                    <input
                      aria-label={rowName + ' ' + (r + 1) + ', ' + columnName + ' ' + (c + 1)}
                      className="min-w-[7rem] w-full bg-transparent px-3 py-3 focus:outline-[#315749]"
                      value={cell}
                      onChange={e => {
                        const updated = [...rows]
                        updated[r] = [...row]
                        updated[r][c] = e.target.value
                        setRows(updated)
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="mt-5 flex flex-wrap items-center gap-2 text-sm">
        <button type="button" className="mr-auto py-2 text-[#315749]" onClick={() => setAdvanced(true)}>
          {t('sheets.title')} ↗
        </button>
        <button type="button" className="px-3 py-2" onClick={onCancel}>{t('common.close')}</button>
        <button type="button" className="rounded-md bg-[#315749] px-4 py-2 text-white disabled:opacity-50"
          disabled={rows.every(row => row.every(cell => !cell.trim()))}
          onClick={() => onSave(rows, editedTable.alignments)}>
          {t('sheets.gfmSave')}
        </button>
      </footer>
    </dialog>
  )
}

export default GfmTableEditorModal
