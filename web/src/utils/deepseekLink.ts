export const DEEPSEEK_CHAT_URL = 'https://chat.deepseek.com/'

/**
 * chat.deepseek.com reads a `q` query parameter and fills it into a new chat.
 * The DeepSeek frontend returned HTTP 414 at ~8.2KB URL length in testing,
 * so keep a safe margin below that. encodeURIComponent turns one Chinese
 * character into 9 characters.
 */
export const DEEPSEEK_MAX_URL_LENGTH = 6000

export const buildDeepSeekUrl = (text: string): string =>
  `${DEEPSEEK_CHAT_URL}?q=${encodeURIComponent(text)}`

export const isDeepSeekUrlWithinLimit = (text: string): boolean =>
  buildDeepSeekUrl(text).length <= DEEPSEEK_MAX_URL_LENGTH

/** Prefer the editor selection; fall back to the whole document text. */
export const resolveDeepSeekText = (selectedText: string, documentContent: string): string =>
  selectedText.trim().length > 0 ? selectedText : documentContent
