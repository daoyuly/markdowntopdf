import assert from 'node:assert/strict'
import { collectPdfOutlineEntries } from './pdfOutline'

const makeHeading = (level: number, top: number, text: string) => ({
  tagName: `H${level}`,
  textContent: text,
  getBoundingClientRect: () => ({ top: 100 + top }),
})

const makeContainer = (headings: ReturnType<typeof makeHeading>[]) =>
  ({
    getBoundingClientRect: () => ({ top: 100 }),
    querySelectorAll: () => headings,
  }) as unknown as HTMLElement

{
  const headings = [
    makeHeading(1, 0, '  Title  '),
    makeHeading(2, 399, 'First'),
    makeHeading(2, 400, 'At boundary'),
    makeHeading(3, 900, '  '),
    makeHeading(3, 950, 'Last\nsection'),
  ]
  const entries = collectPdfOutlineEntries(makeContainer(headings), [400, 800])
  assert.deepEqual(
    entries.map((entry) => [entry.title, entry.level, entry.pageIndex]),
    [
      ['Title', 1, 0],
      ['First', 2, 0],
      ['At boundary', 2, 1],
      ['Last section', 3, 2],
    ],
    'heading level, page index at boundaries, whitespace and empty titles'
  )
}

{
  const entries = collectPdfOutlineEntries(makeContainer([]), [400])
  assert.deepEqual(entries, [], 'no headings → no outline entries')
}

console.log('PDF outline tests passed')
