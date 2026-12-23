import assert from 'node:assert/strict'
import {
  estimateSlideLoad,
  extractReferenceDefinitions,
  extractSlides,
  headingPlainText,
  splitMarkdownBlocks,
  withSlideDefinitions,
  SLIDE_TEXT_BUDGET,
} from './slidesExtraction'

{
  const deck = extractSlides('  \n\n')
  assert.equal(deck.source, 'empty')
  assert.equal(deck.slides.length, 0)
}

{
  // The deepest repeated heading level (h3 here) creates slides; h1 and h2 remain
  // boundaries because they are at or above that level. H1 becomes a
  // standalone cover and its following prose moves to the next slide.
  const md = [
    '# Deck',
    '',
    'intro',
    '',
    '## Part',
    '',
    '### A',
    '',
    'alpha',
    '',
    '### B',
    '',
    'beta',
    '',
    '### C',
    '',
    'gamma',
  ].join('\n')
  const deck = extractSlides(md)
  assert.equal(deck.source, 'headings')
  assert.deepEqual(deck.slides.map((slide) => slide.title), ['Deck', '', 'Part', 'A', 'B', 'C'])
  assert.deepEqual(deck.slides.map((slide) => slide.level), [1, null, 2, 3, 3, 3])
  assert.deepEqual(deck.slides.map((slide) => slide.layout), [
    'cover',
    'content',
    'content',
    'content',
    'content',
    'content',
  ])
  assert.equal(deck.slides[0].content, '# Deck')
  assert.equal(deck.slides[1].content, 'intro')
  assert.equal(deck.slides[2].content, '## Part')
}

{
  // Regression: a chapter can have several second-level headings even when
  // H1 happens to be more frequent in the whole document. The old
  // "most frequent level" heuristic picked H1 here and merged both H2s into
  // one page, so only the first H2 became a slide title.
  const md = [
    '# Chapter A',
    '',
    '## A1',
    '',
    'a1',
    '',
    '## A2',
    '',
    'a2',
    '',
    '# Chapter B',
    '',
    '# Chapter C',
  ].join('\n')
  const deck = extractSlides(md)
  assert.deepEqual(
    deck.slides.map((slide) => slide.title),
    ['Chapter A', 'A1', 'A2', 'Chapter B', 'Chapter C']
  )
  assert.deepEqual(
    deck.slides.map((slide) => slide.level),
    [1, 2, 2, 1, 1]
  )
  assert.equal(deck.slides[1].content, '## A1\n\na1')
  assert.equal(deck.slides[2].content, '## A2\n\na2')
}

{
  // Equal H1/H2 counts also split at the deeper level.
  const deck = extractSlides('# One\n\n## A\n\nalpha\n\n## B\n\nbeta\n\n# Two\n\ntail')
  assert.deepEqual(
    deck.slides.map((slide) => slide.title),
    ['One', 'A', 'B', 'Two', '']
  )
}

{
  // Every H1 is a standalone cover, even when several are present.
  const deck = extractSlides('# One\n\nalpha\n\n# Two\n\nbeta')
  assert.equal(deck.source, 'headings')
  assert.deepEqual(deck.slides.map((slide) => slide.content), [
    '# One',
    'alpha',
    '# Two',
    'beta',
  ])
  assert.deepEqual(deck.slides.map((slide) => slide.layout), [
    'cover',
    'content',
    'cover',
    'content',
  ])
  assert.deepEqual(deck.slides.map((slide) => slide.title), ['One', '', 'Two', ''])
}

{
  // A title with no following prose needs no extra body slide.
  const deck = extractSlides('# Solo')
  assert.equal(deck.slides.length, 1)
  assert.equal(deck.slides[0].layout, 'cover')
  assert.equal(deck.slides[0].content, '# Solo')
}

{
  // A single ordinary horizontal rule does not override a heading-structured
  // document (otherwise the default document would become three huge slides).
  const md = '# Deck\n\n## One\n\ntext\n\n---\n\nmore\n\n## Two\n\nlast'
  const deck = extractSlides(md)
  assert.equal(deck.source, 'headings')
  assert.deepEqual(deck.slides.map((slide) => slide.title), ['Deck', 'One', 'Two'])
  assert.ok(deck.slides[1].content.includes('---'))
}

{
  // Two thematic breaks are an intentional slide separator convention.
  const deck = extractSlides('intro\n\n---\n\nfirst\n\n***\n\nsecond')
  assert.equal(deck.source, 'separators')
  assert.deepEqual(deck.slides.map((slide) => slide.content), ['intro', 'first', 'second'])
  assert.deepEqual(deck.slides.map((slide) => slide.title), ['', '', ''])
}

{
  // An explicit comment works even when there is only one break.
  const deck = extractSlides('# A\n\nfirst\n\n<!-- slide -->\n\n# B\n\nsecond')
  assert.equal(deck.source, 'separators')
  assert.deepEqual(deck.slides.map((slide) => slide.title), ['A', 'B'])
}

{
  // Fenced code is opaque: headings and separators inside it are not syntax
  // for the slide splitter, and code stays with its section.
  const md = [
    '# Deck',
    '',
    '## One',
    '',
    '```md',
    '# not a heading',
    '---',
    '[x]: data:image/png;base64,AAAA',
    '```',
    '',
    '## Two',
    '',
    'tail',
  ].join('\n')
  const deck = extractSlides(md)
  assert.equal(deck.source, 'headings')
  assert.equal(deck.slides.length, 3)
  assert.ok(deck.slides[1].content.includes('# not a heading'))
  assert.ok(deck.slides[1].content.includes('---'))
  assert.equal(deck.definitions, '')
}

{
  // Global reference definitions are lifted out, never counted as content,
  // and can be appended back for each slide's render.
  const data = `data:image/png;base64,${'A'.repeat(2000)}`
  const md = `# Deck\n\n## A\n\n![alt][img]\n\n## B\n\n![b][img]\n\n[img]: ${data}\n`
  const deck = extractSlides(md)
  assert.equal(deck.slides.length, 3)
  assert.ok(deck.definitions.startsWith('[img]: data:image/png;base64,'))
  assert.ok(!deck.slides[1].content.includes('AAAA'))
  assert.ok(deck.slides[1].content.includes('![alt][img]'))
  assert.ok(withSlideDefinitions(deck.slides[1], deck.definitions).includes(deck.definitions))
  assert.equal(withSlideDefinitions(deck.slides[0], deck.definitions), deck.slides[0].content)
  assert.ok(deck.slides[0].content.includes('Deck'))
  assert.equal(estimateSlideLoad(deck.slides[1].content), 14)
}

{
  // A very long section is split on top-level block boundaries; the heading
  // is repeated so every continuation still has its title.
  const body = Array.from({ length: 4 }, (_, index) => `${index}:` + 'a'.repeat(250)).join('\n\n')
  const deck = extractSlides(`# Deck\n\n## Long\n\n${body}`)
  const group = deck.slides.filter((slide) => slide.title === 'Long')
  assert.ok(group.length >= 2, `expected split, got ${group.length}`)
  assert.equal(group[0].continued, false)
  assert.ok(group.slice(1).every((slide) => slide.continued))
  assert.ok(group.every((slide) => slide.content.startsWith('## Long')))
  assert.ok(deck.slides.every((slide) => estimateSlideLoad(slide.content) <= SLIDE_TEXT_BUDGET || slide.level === null))
}

{
  // Heading-less documents fall back to block grouping.
  const md = Array.from({ length: 4 }, (_, index) => `${index}: ` + 'z'.repeat(350)).join('\n\n')
  const deck = extractSlides(md)
  assert.equal(deck.source, 'blocks')
  assert.ok(deck.slides.length >= 2)
  assert.ok(deck.slides.every((slide) => slide.level === null && slide.title === ''))
}

{
  assert.deepEqual(
    splitMarkdownBlocks('before\n\n```ts\nconst a = 1\n\nconst b = 2\n```\n\nafter'),
    ['before', '```ts\nconst a = 1\n\nconst b = 2\n```', 'after']
  )
  assert.equal(headingPlainText('**Hello** [world](https://example.com) `x`'), 'Hello world x')
  const extracted = extractReferenceDefinitions('text\n\n[x]: https://example.com\n\n[^1]: note')
  assert.equal(extracted.definitions, '[x]: https://example.com\n[^1]: note')
  assert.equal(extracted.body, 'text')
  const fenced = extractReferenceDefinitions('```ts\na\n\n\n\nb\n```')
  assert.equal(fenced.body, '```ts\na\n\n\n\nb\n```')
  assert.equal(fenced.definitions, '')
}

console.log('slide extraction tests passed')
