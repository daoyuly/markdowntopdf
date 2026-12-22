import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { IWorkbookData } from '@univerjs/core'
import { createUniver, LocaleType, mergeLocales } from '@univerjs/presets'
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core'
import '@univerjs/preset-sheets-core/lib/index.css'
import type { GfmTableAlignment } from '../utils/gfmTables'
import type { SheetPreview } from '../utils/sheetModel'
import { getLanguageInfo } from '../i18n/config'

type UniverApi = ReturnType<typeof createUniver>['univerAPI']
type WorkbookFacade = ReturnType<UniverApi['createWorkbook']>

export interface SheetGfmData {
  rows: string[][]
  alignments: GfmTableAlignment[]
}

export interface SheetCanvasApi {
  getSnapshot(): IWorkbookData
  getGfmData(): SheetGfmData
  getPreview(): SheetPreview
}

interface SheetCanvasProps {
  initialWorkbook: IWorkbookData
  onChange?: (snapshot: IWorkbookData, preview: SheetPreview) => void
  onReady?: (api: SheetCanvasApi) => void
  className?: string
}

const PREVIEW_ROW_LIMIT = 100
const PREVIEW_COLUMN_LIMIT = 30

// Only load the locale pack that matches the current site language. Languages
// Univer does not ship a pack for fall back to English (same as Excalidraw).
const UNIVER_LOCALES: Record<
  string,
  { type: LocaleType; load: () => Promise<{ default: Record<string, unknown> }> }
> = {
  en: { type: LocaleType.EN_US, load: () => import('@univerjs/preset-sheets-core/locales/en-US') },
  zh: { type: LocaleType.ZH_CN, load: () => import('@univerjs/preset-sheets-core/locales/zh-CN') },
  'zh-TW': { type: LocaleType.ZH_TW, load: () => import('@univerjs/preset-sheets-core/locales/zh-TW') },
  ja: { type: LocaleType.JA_JP, load: () => import('@univerjs/preset-sheets-core/locales/ja-JP') },
  es: { type: LocaleType.ES_ES, load: () => import('@univerjs/preset-sheets-core/locales/es-ES') },
  fr: { type: LocaleType.FR_FR, load: () => import('@univerjs/preset-sheets-core/locales/fr-FR') },
  pt: { type: LocaleType.PT_BR, load: () => import('@univerjs/preset-sheets-core/locales/pt-BR') },
  de: { type: LocaleType.DE_DE, load: () => import('@univerjs/preset-sheets-core/locales/de-DE') },
  it: { type: LocaleType.IT_IT, load: () => import('@univerjs/preset-sheets-core/locales/it-IT') },
  pl: { type: LocaleType.PL_PL, load: () => import('@univerjs/preset-sheets-core/locales/pl-PL') },
  ru: { type: LocaleType.RU_RU, load: () => import('@univerjs/preset-sheets-core/locales/ru-RU') },
  ko: { type: LocaleType.KO_KR, load: () => import('@univerjs/preset-sheets-core/locales/ko-KR') },
  ar: { type: LocaleType.AR_SA, load: () => import('@univerjs/preset-sheets-core/locales/ar-SA') },
  id: { type: LocaleType.ID_ID, load: () => import('@univerjs/preset-sheets-core/locales/id-ID') },
  vi: { type: LocaleType.VI_VN, load: () => import('@univerjs/preset-sheets-core/locales/vi-VN') },
}

const alignmentFromUniver = (value: string | undefined): GfmTableAlignment => {
  if (value === 'left') return 'left'
  if (value === 'center') return 'center'
  if (value === 'normal' || value === 'right') return 'right'
  return 'none'
}

const readColumnAlignments = (
  values: string[][],
  alignments: string[][]
): GfmTableAlignment[] => {
  const width = values[0]?.length ?? 0
  const result: GfmTableAlignment[] = []
  for (let column = 0; column < width; column += 1) {
    let found: GfmTableAlignment = 'none'
    for (let row = 0; row < Math.min(values.length, 5); row += 1) {
      const candidate = alignmentFromUniver(alignments[row]?.[column])
      if (candidate !== 'none') {
        found = candidate
        break
      }
    }
    result.push(found)
  }
  return result
}

const readGfmData = (workbook: WorkbookFacade): SheetGfmData => {
  const sheet = workbook.getActiveSheet()
  const range = sheet.getDataRange()
  const height = Math.max(1, range.getHeight())
  const width = Math.max(1, range.getWidth())
  const window = sheet.getRange(0, 0, height, width)
  const values: string[][] = window
    .getDisplayValues()
    .map((row: string[]) => row.map((cell: string) => cell ?? ''))
  return {
    rows: values,
    alignments: readColumnAlignments(values, window.getHorizontalAlignments()),
  }
}

const readPreview = (workbook: WorkbookFacade): SheetPreview => {
  const sheet = workbook.getActiveSheet()
  const range = sheet.getDataRange()
  const totalRows = range.getHeight()
  const totalColumns = range.getWidth()
  const rows = Math.min(totalRows, PREVIEW_ROW_LIMIT)
  const columns = Math.min(totalColumns, PREVIEW_COLUMN_LIMIT)
  const window = sheet.getRange(0, 0, rows, columns)
  const values: string[][] = window
    .getDisplayValues()
    .map((row: string[]) => row.map((cell: string) => cell ?? ''))
  const nonEmpty = values.some((row) => row.some((cell) => cell.trim() !== ''))
  return {
    rows: nonEmpty ? values : [],
    alignments: nonEmpty
      ? readColumnAlignments(values, window.getHorizontalAlignments())
      : [],
    range: range.getA1Notation(),
    totalRows: nonEmpty ? totalRows : 0,
    totalColumns: nonEmpty ? totalColumns : 0,
    truncated: totalRows > rows || totalColumns > columns,
  }
}

/**
 * Thin React wrapper around Univer Sheets. This module is loaded lazily, so
 * importing it from a route or modal must never happen in the initial bundle.
 */
const SheetCanvas = ({ initialWorkbook, onChange, onReady, className }: SheetCanvasProps) => {
  const { t, i18n } = useTranslation()
  const hostRef = useRef<HTMLDivElement>(null)
  const onChangeRef = useRef(onChange)
  const onReadyRef = useRef(onReady)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const siteLanguage = getLanguageInfo(i18n.resolvedLanguage ?? i18n.language).code

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    onReadyRef.current = onReady
  }, [onReady])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let univerInstance: ReturnType<typeof createUniver>['univer'] | null = null
    let commandDisposable: { dispose(): void } | null = null
    let changeTimer: number | null = null
    const container = document.createElement('div')
    container.style.height = '100%'
    host.append(container)

    setLoading(true)
    setFailed(false)

    const start = async () => {
      try {
        const localeDefinition = UNIVER_LOCALES[siteLanguage] ?? UNIVER_LOCALES.en
        const localePack = await localeDefinition.load()
        if (disposed) return

        const { univer, univerAPI } = createUniver({
          locale: localeDefinition.type,
          locales: {
            [localeDefinition.type]: mergeLocales(localePack.default),
          },
          presets: [
            UniverSheetsCorePreset({
              container,
              header: false,
            }),
          ],
        })
        univerInstance = univer
        if (disposed) return

        const workbook = univerAPI.createWorkbook(initialWorkbook)
        // Univer emits a few setup/focus commands right after mounting (for
        // example set-activate-cell-edit). They do not represent user edits.
        // Compare snapshots so only real workbook changes trigger autosave.
        let lastSnapshotJson = JSON.stringify(workbook.save())
        const publish = () => {
          if (disposed) return
          const snapshot = workbook.save()
          const snapshotJson = JSON.stringify(snapshot)
          if (snapshotJson === lastSnapshotJson) return
          lastSnapshotJson = snapshotJson
          onChangeRef.current?.(snapshot, readPreview(workbook))
        }
        const schedulePublish = () => {
          if (changeTimer !== null) window.clearTimeout(changeTimer)
          changeTimer = window.setTimeout(() => {
            changeTimer = null
            publish()
          }, 250)
        }
        commandDisposable = workbook.onCommandExecuted(schedulePublish)

        const api: SheetCanvasApi = {
          getSnapshot: () => workbook.save(),
          getGfmData: () => readGfmData(workbook),
          getPreview: () => readPreview(workbook),
        }
        onReadyRef.current?.(api)
        setLoading(false)
      } catch (error) {
        if (disposed) return
        console.error('Could not initialize the sheet editor:', error)
        setFailed(true)
        setLoading(false)
      }
    }

    void start()

    return () => {
      disposed = true
      if (changeTimer !== null) window.clearTimeout(changeTimer)
      commandDisposable?.dispose()
      const instance = univerInstance
      queueMicrotask(() => {
        if (instance) {
          try {
            instance.dispose()
          } catch (error) {
            console.error('Could not dispose the sheet editor:', error)
          }
        }
        container.remove()
      })
    }
    // The workbook snapshot and language are captured when the editor opens.
    // Callers remount SheetCanvas with a new key when they need a fresh load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className={`relative h-full w-full min-h-[240px] ${className ?? ''}`}>
      <div ref={hostRef} className="h-full w-full" />
      {loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/70 text-sm text-gray-600">
          {t('sheets.canvasLoading')}
        </div>
      )}
      {failed && (
        <div role="alert" className="absolute inset-0 flex items-center justify-center bg-white text-sm text-red-600">
          {t('sheets.canvasLoadFailed')}
        </div>
      )}
    </div>
  )
}

export default SheetCanvas
