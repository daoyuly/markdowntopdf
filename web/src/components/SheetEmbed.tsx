import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { FileSpreadsheet } from 'lucide-react'
import { useSheetStore } from '../stores/sheetStore'
import { findGfmTables, type GfmTableAlignment } from '../utils/gfmTables'
import { sliceSheetPreview } from '../utils/sheetModel'
import type { MarkdownDocumentMode } from './MarkdownDocument'

interface SheetEmbedProps {
  sheetId: string
  range: string | null
  fallback: string
  mode: MarkdownDocumentMode
  interactive: boolean
  onOpenSheet?: (sheetId: string) => void
}

interface StaticTableProps {
  rows: string[][]
  alignments: GfmTableAlignment[]
}

const alignStyle = (alignment: GfmTableAlignment | undefined) =>
  alignment && alignment !== 'none' ? { textAlign: alignment } : undefined

const SheetStaticTable = ({ rows, alignments }: StaticTableProps) => {
  if (rows.length === 0) return null
  const header = rows[0]
  const body = rows.slice(1)
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-gray-50">
          <tr className="border-b border-gray-200">
            {header.map((cell, index) => (
              <th
                key={index}
                style={alignStyle(alignments[index])}
                className="border border-gray-300 px-3 py-2 text-left font-semibold text-gray-900 break-words"
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-gray-200">
              {row.map((cell, columnIndex) => (
                <td
                  key={columnIndex}
                  style={alignStyle(alignments[columnIndex])}
                  className="border border-gray-300 px-3 py-2 text-gray-700 align-top break-words"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Read-only renderer for a `sheet` fenced block. It prefers the live preview
 * saved with the SheetDoc (kept fresh across tabs) and falls back to the GFM
 * table embedded in the fence when the sheet is missing. No Univer code is
 * loaded here; PDF export uses exactly this static path.
 */
const SheetEmbed = ({
  sheetId,
  range,
  fallback,
  mode,
  interactive,
  onOpenSheet,
}: SheetEmbedProps) => {
  const { t } = useTranslation()
  const doc = useSheetStore((state) => state.docs[sheetId])

  const fallbackTable = useMemo(() => {
    const parsed = findGfmTables(fallback)[0]
    return parsed ? { rows: parsed.rows, alignments: parsed.alignments } : null
  }, [fallback])

  const preview = doc ? sliceSheetPreview(doc.preview, range) : null
  const rows = preview ? preview.rows : fallbackTable?.rows ?? []
  const alignments = preview ? preview.alignments : fallbackTable?.alignments ?? []
  const empty = rows.length === 0 || rows.every((row) => row.every((cell) => cell.trim() === ''))
  const title = doc?.title ?? t('sheets.embeddedTitle')
  const showChrome = interactive && mode === 'preview'

  return (
    <section
      data-sheet-embed={sheetId}
      aria-label={title}
      className={showChrome ? 'my-4 rounded-lg border border-slate-200 bg-white shadow-sm' : 'my-4'}
    >
      {showChrome && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
          <FileSpreadsheet size={15} className="shrink-0 text-emerald-700" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{title}</span>
          {doc && (
            <span className="hidden text-[11px] text-slate-500 sm:inline">
              {t('sheets.rangeLabel', { range: doc.preview.range })}
            </span>
          )}
          {doc && onOpenSheet && (
            <button
              type="button"
              onClick={() => onOpenSheet(sheetId)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {t('sheets.edit')}
            </button>
          )}
        </div>
      )}
      <div className={showChrome ? 'p-3' : ''}>
        {empty ? (
          <p className="text-sm italic text-gray-400">
            {doc ? t('sheets.emptyPreview') : t('sheets.missingShort')}
          </p>
        ) : (
          <SheetStaticTable rows={rows} alignments={alignments} />
        )}
        {showChrome && !doc && (
          <p className="mt-2 text-xs text-amber-700">{t('sheets.missingDescription')}</p>
        )}
        {showChrome && doc?.preview.truncated && (
          <p className="mt-2 text-[11px] text-gray-500">{t('sheets.previewTruncated')}</p>
        )}
      </div>
    </section>
  )
}

export default SheetEmbed
