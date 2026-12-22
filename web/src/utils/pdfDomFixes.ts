interface CodeRun {
  text: string
  color: string
  fontStyle: string
  fontWeight: string
}

/**
 * dompdf.js can slice a long <pre> line in half at a page boundary. Wrapping
 * each rendered code line in its own block gives the paginator safe break
 * points between lines while keeping the syntax-highlight colours.
 */
export const isolateCodeLines = (container: HTMLElement) => {
  const codeBlocks = Array.from(container.querySelectorAll('pre code'))

  for (const rawCode of codeBlocks) {
    if (!(rawCode instanceof HTMLElement) || rawCode.dataset.pdfLines === 'isolated') {
      continue
    }

    const walker = document.createTreeWalker(rawCode, NodeFilter.SHOW_TEXT)
    const lines: CodeRun[][] = [[]]
    const textNodes: Text[] = []
    let node = walker.nextNode()
    while (node) {
      textNodes.push(node as Text)
      node = walker.nextNode()
    }

    for (const textNode of textNodes) {
      const parent = textNode.parentElement
      if (!parent) continue
      const computed = window.getComputedStyle(parent)
      const styleBase = {
        color: computed.color,
        fontStyle: computed.fontStyle,
        fontWeight: computed.fontWeight,
      }
      const parts = (textNode.textContent ?? '').split('\n')
      parts.forEach((part, index) => {
        if (index > 0) lines.push([])
        if (part) {
          lines[lines.length - 1].push({ text: part, ...styleBase })
        }
      })
    }

    // A trailing newline leaves an empty last line; don't add an extra blank.
    if (lines.length > 1 && lines[lines.length - 1].length === 0) {
      lines.pop()
    }

    const fragment = document.createDocumentFragment()
    for (const runs of lines) {
      const line = document.createElement('span')
      line.className = 'mdp-code-line'
      line.style.display = 'block'
      for (const run of runs) {
        const span = document.createElement('span')
        span.style.color = run.color
        span.style.fontStyle = run.fontStyle
        span.style.fontWeight = run.fontWeight
        span.textContent = run.text
        line.appendChild(span)
      }
      fragment.appendChild(line)
    }

    rawCode.replaceChildren(fragment)
    rawCode.dataset.pdfLines = 'isolated'
  }
}
