import { create } from 'zustand'

interface EditorState {
  content: string
  documentName: string
  setContent: (content: string) => void
  setDocumentName: (name: string) => void
  clearContent: () => void
}

const defaultContent = `# Markdown to PDF

欢迎使用本地 Markdown 编辑器。你可以在左侧编辑，切换到「预览」查看效果，然后一键导出 PDF。

## 支持的语法

### 文本样式

这是 **粗体**、*斜体*、~~删除线~~ 和 \`行内代码\`。

> 引用块适合放提示或摘要。

### 列表

- 无序项 A
- 无序项 B
  - 嵌套项 B1

1. 有序项一
2. 有序项二

- [x] 已完成任务
- [ ] 待办任务

### 代码块

\`\`\`ts
function greet(name: string) {
  return \`Hello, \${name}!\`
}
\`\`\`

### 表格

| 功能 | 说明 | 状态 |
|------|------|------|
| 编辑器 | CodeMirror Markdown | 可用 |
| 预览 | GitHub Flavored Markdown | 可用 |
| PDF 导出 | 浏览器端生成 | 可用 |

### 链接与分割线

访问 [项目文档](https://github.com) 了解更多。

---

导出前可先点「预览」，确认排版与 PDF 一致后再下载。
`

export const useEditorStore = create<EditorState>((set) => ({
  content: defaultContent,
  documentName: 'Markdown to PDF',
  setContent: (content: string) => set({ content }),
  setDocumentName: (name: string) => set({ documentName: name }),
  clearContent: () => set({ content: '' }),
}))
