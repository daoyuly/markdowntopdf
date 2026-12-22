import assert from 'node:assert/strict'
import {
  addMindMapChild,
  deleteMindMapNode,
  getHeadingSectionEnds,
  getMindMapNodeSource,
  replaceMindMapNodeText,
} from './mindmapEditing'

const content = [
  '# 根节点',
  '',
  '## 第一节',
  '- 项目 A',
  '  - 子项 A1',
  '  - 子项 A2',
  '- 项目 B',
  '',
  '## 第二节',
  '正文',
  '',
  '### 深层标题',
  '正文',
  '',
  '## 第三节',
  '1. 有序项',
  '2. 无序任务',
  '',
  '```md',
  '## 不是标题',
  '```',
].join('\n')

const heading2 = getMindMapNodeSource(content, { tag: 'h2', lines: '2,3' })
assert.ok(heading2)
assert.equal(heading2.kind, 'heading')
assert.equal(heading2.level, 2)
assert.equal(heading2.startLine, 2)
assert.equal(heading2.endLine, 8)
assert.equal(heading2.text, '第一节')

assert.equal(replaceMindMapNodeText(content, heading2, '新第一节'), content.replace('## 第一节', '## 新第一节'))
assert.equal(replaceMindMapNodeText(content, heading2, '  '), null)
assert.equal(replaceMindMapNodeText(content, heading2, 'a\nb'), null)

const listA = getMindMapNodeSource(content, { tag: 'li', lines: '3,6' })
assert.ok(listA)
assert.equal(listA.kind, 'listItem')
assert.equal(listA.text, '项目 A')
assert.equal(listA.childIndent, '  ')
assert.equal(replaceMindMapNodeText(content, listA, '改名 A'), content.replace('- 项目 A', '- 改名 A'))
const withChild = addMindMapChild(content, listA, '新的子项')
assert.ok(withChild)
assert.ok(withChild.includes('- 项目 A\n  - 子项 A1\n  - 子项 A2\n  - 新的子项\n- 项目 B'))
assert.ok(withChild.includes('## 第二节'))

const headingWithChild = addMindMapChild(content, heading2, '新的子标题')
assert.ok(headingWithChild)
assert.ok(headingWithChild.includes('- 项目 B\n\n### 新的子标题\n\n## 第二节'))
const headingWithListChild = addMindMapChild(content, heading2, '新的列表子项', 'listItem')
assert.ok(headingWithListChild)
assert.ok(headingWithListChild.includes('- 项目 B\n- 新的列表子项\n\n## 第二节'))
assert.equal(deleteMindMapNode(content, heading2).includes('## 第一节'), false)
assert.equal(deleteMindMapNode(content, heading2).includes('项目 A'), false)
assert.ok(deleteMindMapNode(content, heading2).includes('## 第二节') && deleteMindMapNode(content, heading2).includes('### 深层标题'))

const listWithChildren = deleteMindMapNode(content, listA)
assert.ok(!listWithChildren.includes('项目 A'))
assert.ok(!listWithChildren.includes('子项 A1'))
assert.ok(listWithChildren.includes('- 项目 B'))

assert.equal(replaceMindMapNodeText(content, heading2, 'new').includes('## new'), true)
assert.equal(getMindMapNodeSource(content, { tag: 'pre', lines: '18,21' }), null)
assert.equal(getMindMapNodeSource(content, { tag: 'h2', lines: 'bad' }), null)
assert.equal(getMindMapNodeSource(content, undefined), null)
assert.equal(getMindMapNodeSource(content, { tag: 'li', lines: '99,100' }), null)

// Closing ATX hashes are preserved; setext headings are not treated as editable headings.
const closed = '## 标题 ##\n'
const closedSource = getMindMapNodeSource(closed, { tag: 'h2', lines: '0,1' })
assert.ok(closedSource)
assert.equal(closedSource.suffix, ' ##')
assert.equal(replaceMindMapNodeText(closed, closedSource, '新标题'), '## 新标题 ##\n')
assert.equal(getMindMapNodeSource('标题\n===\n', { tag: 'h1', lines: '0,2' }), null)

// The level-6 leaf cannot get another heading level; the UI disables this action.
const level6 = getMindMapNodeSource('###### 末级\n', { tag: 'h6', lines: '0,1' })
assert.ok(level6)
assert.equal(addMindMapChild('###### 末级\n', level6, '新节点'), null)

const section2 = getMindMapNodeSource(content, { tag: 'h2', lines: '8,9' })
assert.ok(section2 && section2.endLine === 14)
const section3 = getMindMapNodeSource(content, { tag: 'h2', lines: '14,15' })
assert.ok(section3 && section3.endLine === 21)


// Token maps cover Setext headings and headings inside code fences.
const tokenEnds = getHeadingSectionEnds([
  { type: 'heading_open', tag: 'h2', map: [2, 3] },
  { type: 'heading_open', tag: 'h2', map: [4, 6] },
  { type: 'heading_close', tag: 'h2', map: null },
  { type: 'heading_open', tag: 'h2', map: [9, 10] },
], 15)
assert.equal(tokenEnds.get(2), 4)
assert.equal(tokenEnds.get(4), 9)
assert.equal(tokenEnds.get(9), 15)
const setextSection = getMindMapNodeSource(content, { tag: 'h2', lines: '2,3' }, tokenEnds)
assert.ok(setextSection)
assert.equal(setextSection.endLine, 4)

console.log('mindmapEditing tests passed')
