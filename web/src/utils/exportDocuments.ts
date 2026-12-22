import type { LocalDocument } from './localDocuments'
import type { SheetDocument } from './sheetModel'

export interface ExportManifestDocument {
  fileName: string
  id: string
  title: string
  contentLength: number
  createdAt: number
  updatedAt: number
}

export interface DocumentsExportManifest {
  format: 'markdowntopdf-markdown-export'
  version: 1
  exportedAt: string
  documents: ExportManifestDocument[]
  sheets?: ExportManifestSheet[]
}

export interface ExportManifestSheet {
  fileName: string
  id: string
  title: string
  revision: number
  updatedAt: number
}

export interface DocumentsExport {
  fileName: string
  bytes: Uint8Array
  manifest: DocumentsExportManifest
}

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const INVALID_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g
const MAX_FILENAME_BASE = 80

const pad = (value: number) => String(value).padStart(2, '0')

/** Timestamped local-time name for the downloaded ZIP archive. */
export const makeExportArchiveName = (date: Date = new Date()): string =>
  `markdowntopdf-markdown-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.zip`

/**
 * Make a title safe as a cross-platform filename and prevent collisions.
 * Names are compared case-insensitively because Windows/macOS filesystems are.
 */
export const assignMarkdownFileNames = (
  documents: LocalDocument[],
  untitledLabel: string
): string[] => {
  const used = new Set<string>()
  return documents.map((document) => {
    let base = document.title
      .normalize('NFC')
      .trim()
      .replace(/\s+/g, ' ')
      .replace(INVALID_FILENAME_CHARS, '-')
      .replace(/[. ]+$/g, '')
    if (!base) base = untitledLabel.trim() || 'Untitled document'
    if (WINDOWS_RESERVED_NAMES.test(base.split('.')[0])) base = `${base}-document`
    base = base.slice(0, MAX_FILENAME_BASE).trim() || 'Untitled document'

    let candidate = `${base}.md`
    let counter = 2
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base} (${counter}).md`
      counter += 1
    }
    used.add(candidate.toLowerCase())
    return candidate
  })
}

/**
 * Build a self-contained ZIP with one .md file per document plus a manifest.
 * The user's Markdown content is stored byte-for-byte (apart from ZIP's
 * compression); no document content is uploaded.
 */
export const buildDocumentsExport = async (
  documents: LocalDocument[],
  options: { untitledLabel: string; exportedAt?: Date; sheets?: SheetDocument[] }
): Promise<DocumentsExport> => {
  const { strToU8, zipSync } = await import('fflate')
  const exportedAt = options.exportedAt ?? new Date()
  const fileNames = assignMarkdownFileNames(documents, options.untitledLabel)
  const files: Record<string, Uint8Array> = {}
  const suppliedSheets = options.sheets ?? []
  let exportedContents = documents.map((document) => document.content)
  let exportedSheets: SheetDocument[] = []

  if (suppliedSheets.length > 0) {
    const { findSheetBlocks, refreshSheetBlockFallbacks } = await import('./sheetBlocks')
    const previews = Object.fromEntries(
      suppliedSheets.map((sheet) => [
        sheet.id,
        { rows: sheet.preview.rows, alignments: sheet.preview.alignments },
      ])
    )
    exportedContents = exportedContents.map((content) => refreshSheetBlockFallbacks(content, previews))
    const referencedSheetIds = new Set<string>()
    for (const content of exportedContents) {
      for (const block of findSheetBlocks(content)) referencedSheetIds.add(block.id)
    }
    exportedSheets = suppliedSheets.filter((sheet) => referencedSheetIds.has(sheet.id))
  }

  documents.forEach((_document, index) => {
    files[fileNames[index]] = strToU8(exportedContents[index])
  })

  for (const sheet of exportedSheets) {
    files[`sheets/${sheet.id}.json`] = strToU8(JSON.stringify(sheet, null, 2))
  }

  const manifest: DocumentsExportManifest = {
    format: 'markdowntopdf-markdown-export',
    version: 1,
    exportedAt: exportedAt.toISOString(),
    documents: documents.map((document, index) => ({
      fileName: fileNames[index],
      id: document.id,
      title: document.title,
      contentLength: exportedContents[index].length,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    })),
    ...(suppliedSheets.length > 0
      ? {
          sheets: exportedSheets.map((sheet) => ({
            fileName: `sheets/${sheet.id}.json`,
            id: sheet.id,
            title: sheet.title,
            revision: sheet.revision,
            updatedAt: sheet.updatedAt,
          })),
        }
      : {}),
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2))

  return {
    fileName: makeExportArchiveName(exportedAt),
    bytes: zipSync(files, { level: 6 }),
    manifest,
  }
}
