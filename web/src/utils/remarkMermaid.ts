import type { Root } from 'mdast'

// A copied <pre><code> can add an anonymous outer fence. Only unwrap
// a single diagram, leaving explicitly labelled Markdown examples alone.
const wrappedDiagram = /^```[ \t]*mermaid[ \t]*\r?\n([\s\S]+?)\r?\n[ \t]*```$/i
const separateLabel = /^mermaid[ \t]*\r?\n/i

// Turndown escapes punctuation in plain <pre> and paragraph text. A single
// escaped diagram can span several paragraphs and indented code nodes.
// Match whole blocks by source offsets so tables below keep their edit offsets.
const restoreEscapedDiagrams = (tree: Root, source: string) => {
  const fence = '\\`\\`\\`'
  if (!source.includes(fence)) return

  const blocks = tree.children
  const marker = /^(?:\\`){3}[ \t]*(mermaid)?[ \t]*(?:<br>)?[ \t]*$/gim
  let index = 0
  let opening: { start: number; body: number } | undefined
  for (const match of source.matchAll(marker)) {
    if (match.index === undefined) continue
    const end = match.index + match[0].length
    if (match[1]) {
      opening = { start: match.index, body: end }
      continue
    }
    if (!opening) continue
    const { start, body } = opening
    opening = undefined
    while (index < blocks.length && (blocks[index].position?.start.offset ?? -1) < start) index++
    const first = blocks[index]
    if (first?.type !== 'paragraph' || first.position?.start.offset !== start) continue
    let last = index
    while (last < blocks.length && (blocks[last].position?.end.offset ?? -1) < end) last++
    const finish = blocks[last]?.position?.end
    if (finish?.offset !== end) continue
    const value = source.slice(body, match.index)
      .replace(/<br>$/gim, '')
      .replace(/\\([\\`*_[\]#>])/g, '$1')
      .trim()
    if (!value) continue
    blocks.splice(index, last - index + 1, {
      type: 'code', lang: 'mermaid', value,
      position: { start: first.position.start, end: finish },
    })
  }
}

export const remarkMermaid = () => (tree: Root, file: { toString(): string }) => {
  restoreEscapedDiagrams(tree, file.toString())
  const visit = (node: Root | Root['children'][number]) => {
    if (node.type === 'code') {
      if (node.lang?.toLowerCase() === 'mermaid') node.lang = 'mermaid'
      if (node.lang) return
      const text = node.value.trim()
      const wrapped = wrappedDiagram.exec(text)
      if (wrapped && !/^```/m.test(wrapped[1])) {
        node.lang = 'mermaid'
        node.value = wrapped[1]
      } else if (separateLabel.test(text)) {
        node.lang = 'mermaid'
        node.value = text.replace(separateLabel, '')
      }
    } else if ('children' in node) {
      node.children.forEach(visit)
    }
  }
  visit(tree)
}
