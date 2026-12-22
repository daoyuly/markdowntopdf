/**
 * Beta release gate.
 *
 * The beta ships the real pieces we can stand behind: editor ⇄ web-lmstudio
 * text collaboration and streaming chat through a user's local
 * OpenAI-compatible server. The WebGPU model catalogue (+ download/load
 * simulation) is still a design demo, so the default beta UI hides those
 * controls instead of making them look real.
 *
 * `?mode=design` or the localStorage flag below keeps the full design demo
 * available for design reviews and the prototype test suite.
 */
export const DESIGN_PREVIEW_STORAGE_KEY = 'web-lmstudio.design-preview'

export function isDesignPreview(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const params = new URLSearchParams(window.location.search)
    if (params.get('mode') === 'design') return true
    return window.localStorage.getItem(DESIGN_PREVIEW_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}
