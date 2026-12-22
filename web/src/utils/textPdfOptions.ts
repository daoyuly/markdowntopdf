import type { WatermarkSettings } from '../stores/watermarkStore'
import { PDF_FONT_COMMON_CHARSET, PDF_FONT_FULL_CHARSET } from './pdfFontCoverage'

/** CSS family name registered for the embedded Chinese text font. */
export const TEXT_PDF_CJK_FONT_FAMILY = 'SourceHanSansSC-Regular'

/** CSS family name registered for code blocks. */
export const TEXT_PDF_MONO_FONT_FAMILY = 'JetBrains Mono'

export interface TextPdfWatermarkOptions {
  text: string
  color: string
  fontFamily: string
  fontSize: number
  fontWeight: 400 | 700
  angle: number
  spacing: [number, number]
  layer: 'over'
}

const DEFAULT_RGB: [number, number, number] = [156, 163, 175]

/**
 * Convert the hex colour stored in the watermark settings into the rgba()
 * form accepted by dompdf.js. Unknown colours fall back to the default grey.
 */
export const hexToRgba = (color: string, opacity: number): string => {
  const raw = color.trim().replace(/^#/, '')
  const expanded =
    raw.length === 3
      ? raw
          .split('')
          .map((part) => part + part)
          .join('')
      : raw
  const match = /^([0-9a-f]{6})$/i.exec(expanded)
  const [r, g, b] = match
    ? ([
        Number.parseInt(match[1].slice(0, 2), 16),
        Number.parseInt(match[1].slice(2, 4), 16),
        Number.parseInt(match[1].slice(4, 6), 16),
      ] as [number, number, number])
    : DEFAULT_RGB
  const alpha = Number.isFinite(opacity) ? Math.min(0.4, Math.max(0.05, opacity)) : 0.12
  return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 1000) / 1000})`
}

/**
 * Translate the app's watermark store settings into the dompdf.js watermark
 * options. The PDF engine paints the watermark as real text on every page.
 */
export const buildTextPdfWatermark = (
  settings: WatermarkSettings
): TextPdfWatermarkOptions | undefined => {
  if (!settings.enabled) return undefined
  const text = settings.text.trim()
  if (!text) return undefined

  return {
    text,
    color: hexToRgba(settings.color, settings.opacity),
    fontFamily: TEXT_PDF_CJK_FONT_FAMILY,
    fontSize: Number.isFinite(settings.fontSize) ? settings.fontSize : 28,
    fontWeight: settings.bold ? 700 : 400,
    angle: Number.isFinite(settings.rotate) ? settings.rotate : -30,
    spacing: [
      Number.isFinite(settings.gapX) ? settings.gapX : 180,
      Number.isFinite(settings.gapY) ? settings.gapY : 140,
    ],
    layer: 'over',
  }
}

export interface KatexFontFace {
  fontFamily: string
  fontWeight: 400 | 700
  fontStyle: 'normal' | 'italic'
}

/** Turn a KaTeX font file name (e.g. KaTeX_Main-BoldItalic.ttf) into a face. */
export const parseKatexFontFile = (fileName: string): KatexFontFace | null => {
  const match = /^(.*)-(Regular|Bold|Italic|BoldItalic)\.ttf$/.exec(fileName)
  if (!match) return null
  return {
    fontFamily: match[1],
    fontWeight: match[2].includes('Bold') ? 700 : 400,
    fontStyle: match[2].includes('Italic') ? 'italic' : 'normal',
  }
}

/** KaTeX's TTF fonts, bundled locally so the math typesetting embeds real glyphs. */
export const KATEX_FONT_FILES = [
  'KaTeX_AMS-Regular.ttf',
  'KaTeX_Caligraphic-Bold.ttf',
  'KaTeX_Caligraphic-Regular.ttf',
  'KaTeX_Fraktur-Bold.ttf',
  'KaTeX_Fraktur-Regular.ttf',
  'KaTeX_Main-Bold.ttf',
  'KaTeX_Main-BoldItalic.ttf',
  'KaTeX_Main-Italic.ttf',
  'KaTeX_Main-Regular.ttf',
  'KaTeX_Math-BoldItalic.ttf',
  'KaTeX_Math-Italic.ttf',
  'KaTeX_SansSerif-Bold.ttf',
  'KaTeX_SansSerif-Italic.ttf',
  'KaTeX_SansSerif-Regular.ttf',
  'KaTeX_Script-Regular.ttf',
  'KaTeX_Size1-Regular.ttf',
  'KaTeX_Size2-Regular.ttf',
  'KaTeX_Size3-Regular.ttf',
  'KaTeX_Size4-Regular.ttf',
  'KaTeX_Typewriter-Regular.ttf',
] as const


/**
 * The default CJK font files are 3,500-common-character subsets (about six
 * times smaller to download). If the document contains any character outside
 * that subset, use the complete fonts so nothing renders as a missing glyph.
 */
export const needsFullFontCoverage = (text: string): boolean => {
  for (const char of text) {
    if (/\s/.test(char)) continue
    if (PDF_FONT_COMMON_CHARSET.has(char)) continue
    // Only pay for the big fonts when they actually add a glyph. Symbols that
    // neither font has (e.g. KaTeX's ∫) are handled by their own font stack.
    if (PDF_FONT_FULL_CHARSET.has(char)) return true
  }
  return false
}
