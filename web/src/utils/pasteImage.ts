export const MAX_PASTED_IMAGE_BYTES = 2 * 1024 * 1024

export interface PastedImageReference {
  label: string
  alt: string
  dataUrl: string
}

export interface ImageReferenceInsertion {
  changes: Array<{ from: number; to: number; insert: string }>
  cursor: number
}

export const escapeImageAlt = (alt: string): string =>
  alt
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\\[\]])/g, '\\$1')

const hasImageType = (file: File | null): file is File =>
  Boolean(
    file &&
      (file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name))
  )

export const createPastedImageLabel = (): string =>
  `mdp-paste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Read image files from a clipboard paste event, preferring `files`. */
export const getClipboardImageFiles = (clipboard: DataTransfer | null): File[] => {
  if (!clipboard) return []
  const files: File[] = []
  for (const file of Array.from(clipboard.files ?? [])) {
    if (hasImageType(file)) files.push(file)
  }
  if (files.length > 0) return files
  for (const item of Array.from(clipboard.items ?? [])) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (hasImageType(file)) files.push(file)
  }
  return files
}

export const readImageFileAsDataUrl = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Image read failed'))
    reader.readAsDataURL(file)
  })

/**
 * Build the CodeMirror changes for one or more pasted images. The visible
 * marker stays at the cursor, while the huge base64 data URL is appended as a
 * Markdown reference definition at the end of the document (same convention
 * as the drawing modal).
 */
export const buildImageReferenceInsertion = (
  docText: string,
  from: number,
  to: number,
  images: PastedImageReference[]
): ImageReferenceInsertion => {
  if (images.length === 0) return { changes: [], cursor: from }

  const before = from > 0 ? docText.charAt(from - 1) : ''
  const after = to < docText.length ? docText.charAt(to) : ''
  const prefix = from > 0 && before !== '\n' ? '\n\n' : ''
  const suffix = after && after !== '\n' ? '\n\n' : '\n'
  const markers = images.map((image) => `![${escapeImageAlt(image.alt)}][${image.label}]`).join('\n\n')
  const insertion = `${prefix}${markers}${suffix}`

  const definitions = images.map((image) => `[${image.label}]: ${image.dataUrl}`).join('\n')
  const tail = docText.slice(Math.max(0, docText.length - 2))
  const definitionPrefix =
    docText.length === 0 ? '\n' : tail.endsWith('\n\n') ? '' : tail.endsWith('\n') ? '\n' : '\n\n'
  const definition = `${definitionPrefix}${definitions}\n`

  return {
    changes: [
      { from, to, insert: insertion },
      { from: docText.length, to: docText.length, insert: definition },
    ],
    cursor: from + insertion.length,
  }
}
