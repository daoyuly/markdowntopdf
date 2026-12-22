import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import {
  buildImageReferenceInsertion,
  escapeImageAlt,
  getClipboardImageFiles,
  MAX_PASTED_IMAGE_BYTES,
} from './pasteImage'

const apply = (doc: string, from: number, to: number, images: Parameters<typeof buildImageReferenceInsertion>[3]) => {
  const { changes, cursor } = buildImageReferenceInsertion(doc, from, to, images)
  const state = EditorState.create({ doc })
  const next = state.update({ changes, selection: { anchor: cursor } }).state
  return { doc: next.doc.toString(), cursor: next.selection.main.from }
}

assert.equal(escapeImageAlt('  my [photo]\\name  '), 'my \\[photo\\]\\\\name')
assert.equal(MAX_PASTED_IMAGE_BYTES, 2 * 1024 * 1024)

const image = { label: 'mdp-paste-1', alt: 'screen shot', dataUrl: 'data:image/png;base64,AAA=' }
{
  const result = apply('hello world', 5, 5, [image])
  assert.ok(result.doc.includes('hello\n\n![screen shot][mdp-paste-1]\n\n world'))
  assert.ok(result.doc.endsWith('\n[mdp-paste-1]: data:image/png;base64,AAA=\n'))
  assert.equal(result.cursor, 'hello\n\n![screen shot][mdp-paste-1]\n\n'.length)
}

{
  const result = apply('before', 6, 6, [image, { ...image, label: 'mdp-paste-2', alt: 'second' }])
  assert.ok(result.doc.includes('![screen shot][mdp-paste-1]\n\n![second][mdp-paste-2]'))
  assert.ok(result.doc.includes('[mdp-paste-1]: data:image/png;base64,AAA=\n[mdp-paste-2]: data:image/png;base64,AAA='))
}

{
  const result = apply('', 0, 0, [image])
  assert.ok(result.doc.includes('![screen shot][mdp-paste-1]'))
  assert.ok(result.doc.includes('[mdp-paste-1]: data:image/png;base64,AAA='))
}

{
  const blank = {
    files: [] as File[],
    items: [
      { kind: 'string', type: 'text/plain' },
      { kind: 'file', type: 'image/png', getAsFile: () => ({ type: 'image/png', size: 10 }) },
      { kind: 'file', type: 'text/plain', getAsFile: () => ({ type: 'text/plain', size: 10 }) },
    ],
  } as unknown as DataTransfer
  const files = getClipboardImageFiles(blank)
  assert.equal(files.length, 1)
  assert.equal(files[0].type, 'image/png')
  assert.deepEqual(getClipboardImageFiles(null), [])
}


{
  const result = apply('abc', 0, 3, [image])
  assert.ok(result.doc.includes('![screen shot][mdp-paste-1]'))
  assert.ok(!result.doc.includes('abc'), 'a selection reaching the document end is replaced')
}

console.log('paste image tests passed')
