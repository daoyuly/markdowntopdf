/**
 * Helpers shared by the text-based and image-based PDF exporters. Both render
 * the document off-screen, so they must wait until asynchronous content
 * (images, Mermaid diagrams, web fonts) has settled before reading the DOM.
 */

export const waitForNextPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve())
    })
  })

export const waitForImages = async (container: HTMLElement) => {
  const images = Array.from(container.querySelectorAll('img'))
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve()
            return
          }
          img.onload = () => resolve()
          img.onerror = () => resolve()
        })
    )
  )
}

/**
 * Mermaid renders asynchronously (its module is loaded on demand). Wait for
 * every diagram in the export container to settle before exporting, otherwise
 * diagrams would be blank when exporting from edit mode.
 */
export const waitForMermaid = async (container: HTMLElement, timeoutMs = 15000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!container.querySelector('[data-mermaid-state="loading"]')) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

export const waitForFonts = async () => {
  if (typeof document !== 'undefined' && document.fonts) {
    await document.fonts.ready
  }
}

/** Wait until every asynchronous part of an off-screen export is ready. */
export const waitForExportContent = async (container: HTMLElement) => {
  await waitForNextPaint()
  await waitForMermaid(container)
  await waitForImages(container)
  await waitForFonts()
  await new Promise((resolve) => setTimeout(resolve, 50))
}
