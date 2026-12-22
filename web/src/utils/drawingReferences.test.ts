import assert from 'node:assert/strict'
import { isDrawingLabel, replaceDrawingReferenceData } from './drawingReferences'

const oldUrl = 'data:image/png;base64,AAAA'
const newUrl = 'data:image/png;base64,BBBB'
const content = [
  '# 图',
  '',
  '![画图][mdp-drawing-a1]',
  '',
  '![另一张][mdp-drawing-b2]',
  '',
  '[mdp-drawing-a1]: data:image/png;base64,AAAA',
  '[mdp-drawing-b2]: data:image/png;base64,CCCC',
  '结尾',
].join('\n')

const replaced = replaceDrawingReferenceData(content, 'mdp-drawing-a1', newUrl)
assert.ok(replaced)
assert.ok(replaced.includes('[mdp-drawing-a1]: data:image/png;base64,BBBB'))
assert.ok(replaced.includes('[mdp-drawing-b2]: data:image/png;base64,CCCC'))
assert.ok(replaced.includes('![画图][mdp-drawing-a1]'))
assert.ok(replaced.includes('![另一张][mdp-drawing-b2]'))
assert.ok(!replaced.includes(oldUrl))
assert.equal(replaced.split('\n').length, content.split('\n').length)

assert.equal(replaceDrawingReferenceData(content, 'mdp-drawing-not-found', newUrl), null)
assert.equal(replaceDrawingReferenceData(content, 'mdp-drawing-a1', 'https://example.com/a.png'), null)
assert.equal(replaceDrawingReferenceData(content, 'bad/label', newUrl), null)
assert.equal(replaceDrawingReferenceData(content, 'mdp-drawing-a1', 'data:image/svg+xml;base64,AAA'), null)
assert.equal(replaceDrawingReferenceData(content, 'mdp-drawing-a1', newUrl + '\nX'), null)
assert.equal(isDrawingLabel('mdp-drawing-abc123'), true)
assert.equal(isDrawingLabel('mdp-drawing-A-B'), false)
assert.equal(isDrawingLabel('other-label'), false)

console.log('drawingReferences tests passed')
