import { create } from 'zustand'
import {
  DEFAULT_DOCUMENT_TITLE,
  WORKSPACE_STORAGE_KEY,
  createLocalDocument,
  createDocumentId,
  normalizeWorkspace,
  nextUntitledTitle,
  parseWorkspace,
  serializeWorkspace,
  type LocalDocument,
} from '../utils/localDocuments'

export type SaveStatus = 'saved' | 'saving' | 'error'
export type SaveError = 'quota' | 'unavailable'

export interface EditorState {
  documents: LocalDocument[]
  activeDocumentId: string
  content: string
  documentName: string
  saveStatus: SaveStatus
  savedAt: number | null
  saveError: SaveError | null

  setContent: (content: string) => void
  setDocumentName: (name: string) => void
  clearContent: () => void

  addDocument: (options?: {
    title?: string
    content?: string
    untitledLabel?: string
  }) => string
  selectDocument: (id: string) => void
  deleteDocument: (id: string, untitledLabel?: string) => void
}

const defaultContent = `# Markdown to PDF

写下想法，看见思路。试着把下面的标题换成自己的问题，再切到「思维导图」，看看哪些想法连在了一起。

## 支持的语法

### 文本样式

支持 **粗体**、*斜体*、~~删除线~~、\`行内代码\`，以及 <kbd>Ctrl</kbd> + <kbd>P</kbd> 和 <sup>上标</sup> 这样的内联 HTML。

> 引用块适合放提示或摘要。

### 列表与任务

- 无序项 A
- 无序项 B
  - 嵌套项 B1

1. 有序项一
2. 有序项二

- [x] 已完成任务
- [ ] 待办任务

### 链接与标题锚点

访问 [项目文档](https://github.com) 了解更多，或跳转到 [数学公式](#数学公式)。

### 表格

| 左对齐 | 居中 | 右对齐 |
|:-------|:----:|-------:|
| 编辑器 | CodeMirror Markdown | 可用 |
| 预览 | GitHub Flavored Markdown | 可用 |
| PDF 导出 | 浏览器端生成 | 可用 |

### 代码块

\`\`\`ts
function greet(name: string) {
  return 'Hello, ' + name + '!'
}
\`\`\`

### 数学公式

行内公式：$a^2 + b^2 = c^2$

$$
\\int_0^1 x^2\\,dx = \\frac{1}{3}
$$

\`\`\`math
\\sum_{i=1}^n i = \\frac{n(n+1)}{2}
\`\`\`

### Mermaid 图表

\`\`\`mermaid
flowchart LR
  A[Markdown] --> B[预览]
  B --> C[PDF]
\`\`\`

### 脚注

这是一条脚注引用[^1]。

[^1]: 脚注会显示在文档末尾。

### 内联 HTML

<details>
<summary>点击展开</summary>
这里的内容来自经过白名单清洗的内联 HTML。
</details>

---

先在「预览」中检查内容，再打开下载的 PDF，核对分页和水印。
`

// Exact content of the previous built-in sample. Existing workspaces that
// still contain it unmodified are upgraded to the new syntax sample.
const LEGACY_DEFAULT_CONTENT = "# Markdown to PDF\n\n欢迎使用本地 Markdown 编辑器。文档会自动保存在当前浏览器；你可以在左侧新建、切换多个文档，编辑后切换到「预览」查看效果，然后一键导出 PDF。\n\n## 支持的语法\n\n### 文本样式\n\n这是 **粗体**、*斜体*、~~删除线~~ 和 `行内代码`。\n\n> 引用块适合放提示或摘要。\n\n### 列表\n\n- 无序项 A\n- 无序项 B\n  - 嵌套项 B1\n\n1. 有序项一\n2. 有序项二\n\n- [x] 已完成任务\n- [ ] 待办任务\n\n### 代码块\n\n```ts\nfunction greet(name: string) {\n  return `Hello, ${name}!`\n}\n```\n\n### 表格\n\n| 功能 | 说明 | 状态 |\n|------|------|------|\n| 编辑器 | CodeMirror Markdown | 可用 |\n| 预览 | GitHub Flavored Markdown | 可用 |\n| PDF 导出 | 浏览器端生成 | 可用 |\n\n### 链接与分割线\n\n访问 [项目文档](https://github.com) 了解更多。\n\n---\n\n导出前可先点「预览」，确认排版与 PDF 一致后再下载。\n"

const initialDocument = createLocalDocument({
  title: 'Markdown to PDF',
  content: `# 在城里，找一条安静的路

## 从家门口出发

我想在城里找一条散步的路。下班后走上半小时，能听见风吹树叶，也能在天黑前回家。

## 两条路，两个傍晚

- 河岸线：水面开阔，一路能看见落日。
- 松林线：坡道尽头有一张背对公路的长椅。

| 路线 | 步行时间 | 过街次数 |
| --- | --- | --- |
| 河岸 | 35 分钟 | 4 次 |
| 松林 | 28 分钟 | 1 次 |

## 再走一次

我原来选了河岸，想看落日。可那天走了四个路口，每一次等灯，身边都是车声。

明天走松林线。我要找的那半小时，安静比风景更重要。`,
})

type EditorSnapshot = Pick<
  EditorState,
  | 'documents'
  | 'activeDocumentId'
  | 'content'
  | 'documentName'
  | 'saveStatus'
  | 'savedAt'
  | 'saveError'
>

const createFreshSnapshot = (): EditorSnapshot => ({
  documents: [initialDocument],
  activeDocumentId: initialDocument.id,
  content: initialDocument.content,
  documentName: initialDocument.title,
  saveStatus: 'saved',
  savedAt: null,
  saveError: null,
})

// A closing page cannot await a Web Lock. Save just that tab's pending
// changes under a unique key, then fold them into the next locked write.
const PENDING = WORKSPACE_STORAGE_KEY + ':pending:'
const initialPatches: string[] = []
const readDisk = (consumed?: string[]) => {
  let workspace = parseWorkspace(localStorage.getItem(WORKSPACE_STORAGE_KEY))
  const keys = Object.keys(localStorage).filter(key => key.startsWith(PENDING)).sort()
  for (const key of keys) {
    const raw = localStorage.getItem(key)
    if (!raw) continue
    let patch
    try { patch = JSON.parse(raw) } catch { continue }
    if (!Array.isArray(patch?.documents) || !Array.isArray(patch.deleted)) continue
    const changes = normalizeWorkspace(patch)?.documents ?? []
    const byId = new Map(workspace?.documents.map(doc => [doc.id, doc]))
    for (const id of patch.deleted ?? []) byId.delete(id)
    for (const doc of changes) byId.set(doc.id, doc)
    workspace = normalizeWorkspace({ documents: [...byId.values()], activeDocumentId: patch.activeDocumentId })
    consumed?.push(key)
  }
  return workspace
}

const loadInitialSnapshot = (): EditorSnapshot => {
  let parsedWorkspace: ReturnType<typeof readDisk>
  try { parsedWorkspace = readDisk(initialPatches) } catch { return createFreshSnapshot() }
  if (!parsedWorkspace) return createFreshSnapshot()

  // Update the old default sample for users who never changed it. Other
  // documents (and edited samples) are left exactly as they are.
  const originalDocuments = parsedWorkspace.documents
  const upgradedDocuments = originalDocuments.map((doc) =>
    doc.content === LEGACY_DEFAULT_CONTENT
      ? { ...doc, content: defaultContent, updatedAt: Date.now() }
      : doc
  )
  const sampleWasUpgraded = upgradedDocuments.some(
    (doc, index) => doc !== originalDocuments[index]
  )
  const workspace = sampleWasUpgraded
    ? { ...parsedWorkspace, documents: upgradedDocuments }
    : parsedWorkspace

  const active =
    workspace.documents.find((doc) => doc.id === workspace.activeDocumentId) ??
    workspace.documents[0]

  return {
    documents: workspace.documents,
    activeDocumentId: active.id,
    content: active.content,
    documentName: active.title,
    saveStatus: sampleWasUpgraded ? 'saving' : 'saved',
    savedAt: active.updatedAt,
    saveError: null,
  }
}

export const useEditorStore = create<EditorState>((set, get) => ({
  ...loadInitialSnapshot(),

  setContent: (content: string) => {
    if (get().content === content) return
    const now = Date.now()
    set((state) => ({
      content,
      documents: state.documents.map((doc) =>
        doc.id === state.activeDocumentId ? { ...doc, content, updatedAt: now } : doc
      ),
      saveStatus: 'saving',
      saveError: null,
    }))
    scheduleWorkspaceSave()
  },

  setDocumentName: (name: string) => {
    if (get().documentName === name) return
    const now = Date.now()
    set((state) => ({
      documentName: name,
      documents: state.documents.map((doc) =>
        doc.id === state.activeDocumentId ? { ...doc, title: name, updatedAt: now } : doc
      ),
      saveStatus: 'saving',
      saveError: null,
    }))
    scheduleWorkspaceSave()
  },

  clearContent: () => {
    get().setContent('')
  },

  addDocument: (options = {}) => {
    const state = get()
    const untitledLabel = options.untitledLabel ?? DEFAULT_DOCUMENT_TITLE
    const title = options.title?.trim()
      ? options.title
      : nextUntitledTitle(state.documents.map((doc) => doc.title), untitledLabel)
    const document = createLocalDocument({
      title,
      content: options.content ?? '',
    })

    set({
      documents: [document, ...state.documents],
      activeDocumentId: document.id,
      content: document.content,
      documentName: document.title,
      saveStatus: 'saving',
      saveError: null,
    })
    scheduleWorkspaceSave()
    return document.id
  },

  selectDocument: (id: string) => {
    const state = get()
    if (state.activeDocumentId === id) return
    const document = state.documents.find((doc) => doc.id === id)
    if (!document) return

    set({
      activeDocumentId: document.id,
      content: document.content,
      documentName: document.title,
      saveStatus: 'saving',
    })
    // Remember the selected document across reloads too.
    scheduleWorkspaceSave()
  },

  deleteDocument: (id: string, untitledLabel = DEFAULT_DOCUMENT_TITLE) => {
    const state = get()
    if (!state.documents.some((doc) => doc.id === id)) return

    let documents = state.documents.filter((doc) => doc.id !== id)
    let active = documents.find((doc) => doc.id === state.activeDocumentId)

    if (!active) {
      active = documents.reduce<LocalDocument | undefined>(
        (latest, doc) => (!latest || doc.updatedAt > latest.updatedAt ? doc : latest),
        undefined
      )
    }
    if (!active) {
      active = createLocalDocument({ title: untitledLabel })
      documents = [active]
    }

    set({
      documents,
      activeDocumentId: active.id,
      content: active.content,
      documentName: active.title,
      saveStatus: 'saving',
      saveError: null,
    })
    scheduleWorkspaceSave()
  },
}))

const SAVE_DEBOUNCE_MS = 400
let saveTimer: ReturnType<typeof setTimeout> | null = null

const storageErrorCode = (error: unknown): SaveError => {
  const name =
    error && typeof error === 'object' ? (error as { name?: string }).name : ''
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') {
    return 'quota'
  }
  return 'unavailable'
}

// Compare with this tab's last snapshot so an old tab cannot discard a
// document imported, edited or deleted elsewhere. Local pending edits win.
let baseline = new Map(useEditorStore.getState().documents.map(doc => [doc.id, doc]))
if (useEditorStore.getState().saveStatus === 'saving') baseline.clear()

const withWorkspaceLock = <T>(write: () => T) =>
  typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request(WORKSPACE_STORAGE_KEY, write)
    : write()

const mergedDocuments = (consumed: string[]): LocalDocument[] => {
  const { documents } = useEditorStore.getState()
  const disk = readDisk(consumed)
  if (!disk) return documents
  const localChanged = documents.filter(doc => baseline.get(doc.id) !== doc)
  const ids = new Set(documents.map(doc => doc.id))
  const changed = new Set(localChanged.map(doc => doc.id))
  const remote = disk.documents.filter(doc =>
    !changed.has(doc.id) && (ids.has(doc.id) || !baseline.has(doc.id)))
  return [...localChanged, ...remote]
}

const persistWorkspace = (documents: LocalDocument[], activeDocumentId: string, consumed: string[]) => {
  const active = documents.find(doc => doc.id === activeDocumentId) ?? documents[0]
  localStorage.setItem(WORKSPACE_STORAGE_KEY, serializeWorkspace({ documents, activeDocumentId: active.id }))
  for (const key of consumed) localStorage.removeItem(key)
  baseline = new Map(documents.map(doc => [doc.id, doc]))
  useEditorStore.setState({
    documents, activeDocumentId: active.id, content: active.content, documentName: active.title,
    saveStatus: 'saved', savedAt: Date.now(), saveError: null,
  })
}

const saveLatestWorkspace = () => {
  const state = useEditorStore.getState()
  try {
    const consumed: string[] = []
    const documents = mergedDocuments(consumed)
    if (state.saveStatus === 'saved' && state.savedAt !== null && !consumed.length) return
    persistWorkspace(documents.length ? documents : [createLocalDocument()], state.activeDocumentId, consumed)
  } catch (error) {
    useEditorStore.setState({ saveStatus: 'error', saveError: storageErrorCode(error) })
  }
}

const writeWorkspaceNow = () => withWorkspaceLock(saveLatestWorkspace)

/** Only publish the new document to the UI after the entire workspace fits. */
export const saveSharedDocument = (copy: LocalDocument) => withWorkspaceLock(() => {
  const consumed: string[] = []
  const docs = mergedDocuments(consumed)
  const names = new Set(docs.map(doc => doc.title))
  let title = copy.title
  for (let i = 2; names.has(title); i++) title = `${copy.title} (${i})`
  persistWorkspace([{ ...copy, title }, ...docs], copy.id, consumed)
})

export const reopenSharedDocument = (fingerprint: string) => withWorkspaceLock(() => {
  const consumed: string[] = []
  const docs = mergedDocuments(consumed)
  const prior = docs.find(doc => doc.shareFingerprint === fingerprint)
  if (!prior) return false
  persistWorkspace(docs, prior.id, consumed)
  return true
})

/** Cancel the debounce and write the workspace immediately. */
export const flushWorkspaceSave = (): void => {
  if (saveTimer !== null) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  writeWorkspaceNow()
}

const scheduleWorkspaceSave = (): void => {
  if (saveTimer !== null) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    writeWorkspaceNow()
  }, SAVE_DEBOUNCE_MS)
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key?.startsWith(PENDING) && event.newValue) {
      void writeWorkspaceNow()
      return
    }
    if (event.key !== WORKSPACE_STORAGE_KEY || !event.newValue) return
    const { activeDocumentId, saveStatus } = useEditorStore.getState()
    if (saveStatus !== 'saved') return // merge on the pending write instead
    const disk = parseWorkspace(localStorage.getItem(WORKSPACE_STORAGE_KEY))
    if (!disk) return
    const active = disk.documents.find(doc => doc.id === activeDocumentId) ?? disk.documents[0]
    baseline = new Map(disk.documents.map(doc => [doc.id, doc]))
    useEditorStore.setState({
      documents: disk.documents, activeDocumentId: active.id, content: active.content,
      documentName: active.title, savedAt: active.updatedAt,
    })
  })
  if (useEditorStore.getState().saveStatus === 'saving' || initialPatches.length) {
    void writeWorkspaceNow()
  }
  window.addEventListener('pagehide', () => {
    const { activeDocumentId, documents, saveStatus } = useEditorStore.getState()
    if (saveStatus === 'saved') return
    if (!navigator.locks) return flushWorkspaceSave()
    const ids = new Set(documents.map(doc => doc.id))
    try {
      localStorage.setItem(PENDING + Date.now() + ':' + createDocumentId(), JSON.stringify({
        activeDocumentId,
        documents: documents.filter(doc => baseline.get(doc.id) !== doc),
        deleted: [...baseline.keys()].filter(id => !ids.has(id)),
      }))
    } catch {
      // A large edit may fit in place but exceed quota as a second copy.
      // Re-read and merge synchronously before the browser destroys this tab.
      saveLatestWorkspace()
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushWorkspaceSave()
  })
}
