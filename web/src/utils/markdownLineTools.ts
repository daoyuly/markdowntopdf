/**
 * Pure text transforms used by the editor toolbar. Inline buttons wrap the
 * selection; block buttons (headings, quotes, lists) edit the selected lines
 * in place so repeated clicks replace the line prefix instead of nesting
 * Markdown syntax inside itself.
 */

const HEADING_PREFIX = /^ {0,3}#{1,6}[ \t]+/
const QUOTE_PREFIX = /^ {0,3}> ?/
const BULLET_PREFIX = /^ {0,3}[-+*][ \t]+/
const ORDERED_PREFIX = /^ {0,3}\d+[.)][ \t]+/

const headingPrefix = (level: number) =>
  new RegExp(`^ {0,3}#{${level}}[ \\t]+`)

/** Toggle a heading of the given level; switches other heading levels. */
export const toggleHeading = (line: string, level: number): string => {
  const content = line.replace(HEADING_PREFIX, '')
  if (headingPrefix(level).test(line)) return content
  return `${'#'.repeat(level)} ${content}`
}

/** Toggle a blockquote marker on a single line. */
export const toggleQuote = (line: string): string => {
  if (QUOTE_PREFIX.test(line)) return line.replace(QUOTE_PREFIX, '')
  return line.trim() === '' ? line : `> ${line}`
}

/** Toggle a bullet marker. Existing ordered markers are converted. */
export const toggleBullet = (line: string): string => {
  if (BULLET_PREFIX.test(line)) return line.replace(BULLET_PREFIX, '')
  return `- ${line.replace(ORDERED_PREFIX, '')}`
}

/** Toggle an ordered list across the selected lines, renumbering them 1..n. */
export const toggleOrderedList = (lines: string[]): string[] => {
  if (lines.every((line) => ORDERED_PREFIX.test(line))) {
    return lines.map((line) => line.replace(ORDERED_PREFIX, ''))
  }
  return lines.map((line, index) => {
    const content = line.replace(ORDERED_PREFIX, '').replace(BULLET_PREFIX, '')
    return `${index + 1}. ${content}`
  })
}
