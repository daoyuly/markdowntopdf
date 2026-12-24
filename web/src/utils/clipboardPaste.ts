/**
 * Clipboard HTML from a browser is not always worth converting. Copying
 * plain text from a terminal or a plain-text page can still leave an
 * `<html><body><span>` wrapper behind; feeding that through an HTML-to-Markdown
 * converter could change intentional spaces and line breaks.
 *
 * Only use the rich-text path when the clipboard actually contains a block or
 * inline structure that Markdown can preserve. Otherwise CodeMirror's normal
 * plain-text paste remains the fallback.
 */
const STRUCTURED_HTML =
  /<\s*(?:h[1-6]|p|div|ul|ol|li|table|thead|tbody|tfoot|tr|td|th|caption|blockquote|pre|code|strong|b|em|i|u|s|strike|del|a|img|br|hr|dl|dt|dd|details|summary|figure|figcaption|section|sup|sub)\b/i

// Google Docs and Word keep emphasis in inline CSS, and Word list paragraphs
// use the mso-list property rather than a real <ul>/<ul>.
const FORMATTING_STYLE =
  /\b(?:style\s*=\s*(?:"[^"]*|'[^']*')|mso-list\s*:)/i

export const shouldConvertClipboardHtml = (html: string, plainText = ''): boolean => {
  if (!html.trim()) return false
  // Editors often copy the Markdown source alongside an HTML representation.
  // Turndown would escape its fences or nest them inside another code block.
  if (/^ {0,3}(?:`{3,}|~{3,})[ \t]*mermaid[ \t]*$/im.test(plainText)) return false
  return STRUCTURED_HTML.test(html) || FORMATTING_STYLE.test(html)
}
