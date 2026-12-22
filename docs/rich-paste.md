# 富文本粘贴：剪贴板 HTML 转为 Markdown

日期：2026-12-22

用户反馈「不兼容复制过来的内容的格式」。此前编辑器只走 CodeMirror 的纯文本粘贴：从网页、Google Docs、Word、Excel 复制的内容会丢失标题、列表、链接、表格和强调等结构。浏览器在粘贴事件里同时提供 `text/html` 与 `text/plain`，本轮增加了优先从 HTML 还原 Markdown 的路径。

## 行为

- 剪贴板有结构化的 HTML（标题、段落、列表、链接、表格、代码、强调等），或带有 `style` 内联格式 / Word 的 `mso-list` 时，先 `preventDefault`，把 HTML 转成 Markdown 后替换当前选区。
- 转换用 `turndown@7.2.0` + `turndown-plugin-gfm@1.0.2`，只在第一次富文本粘贴时动态加载（17.39KB，gzip 6.17KB，不进入首屏或 Editor 初始 chunk）。
- 保留：ATX 标题、粗体/斜体/删除线/下划线/上下标、链接、图片、嵌套有序/无序列表、引用、围栏代码块（含语言）、GFM 表格、任务列表。
- 兼容常见来源：
  - **Google Docs** 常见的 `<b style="font-weight:normal">` 整篇包裹会被解除；`font-weight:700`、`font-style:italic`、`text-decoration: underline/line-through`、`vertical-align: super/sub` 等内联 CSS 转为 Markdown/允许的内联 HTML；嵌套同样的样式不会重复加粗/倾斜。
  - **Word** 的 `mso-list` 段落和 marker span 会转为带层级的列表项，`1.` 类 marker 转为有序列表。
  - **Excel / 表格** 的首行 `<td>`（通常没有 `<th>`）会提升为 GFM 表头，并清理单元格间的空白文本节点；没有表头的表格不再以原始 `<table>` HTML 留在 Markdown 里。
- 安全：用 `DOMParser` 做惰性解析，不执行脚本；清除 `script/style/iframe/object/...`、所有 `on*` 事件属性、`javascript:` / `vbscript:` / `file:` 链接及非图片 `data:` URL；仅保留 http(s)、mailto、tel、相对路径与安全的栅格图片 data URL。预览端原来的 rehype-sanitize 继续生效，本轮只为转换出的 `<u>` 下划线增加允许标签。
- 保持原有图片粘贴：没有纯文本的截图/复制图片仍按原来的方式内嵌为 Markdown 图片引用 + 文末 data URL，即使浏览器同时给了只有图片的 HTML；纯文本或只有 `<meta><span>` 包装的普通文本（比如粘贴 Markdown 源码）走原生 `text/plain` 路径，不被转义改写。
- 以下内容 Markdown 无法表达，会被舍弃：字体、字号、颜色、对齐、缩进 CSS、复杂合并单元格等。HTML 里不安全的代码和外壳不会写进文档。

## 实现

- `web/src/utils/clipboardPaste.ts`：轻量检测是否值得走富文本路径。
- `web/src/utils/clipboardHtmlToMarkdown.ts`：DOMParser 清洗 + Google Docs CSS 归一化 + Word 列表/表格归一化 + Turndown/GFM 转换。
- `web/src/types/turndown-plugin-gfm.d.ts`：插件缺少官方类型声明。
- `web/src/components/Editor.tsx`：paste 处理器优先处理图片/富文本/纯文本；HTML 转换异步完成后用 `view.state.replaceSelection(markdown)` 写回并保留撤销历史。
- `web/src/components/MarkdownDocument.tsx`：预览 HTML 白名单增加 `<u>`。

## 验证

新增 `web/scripts/rich-paste-check.mjs`（27 断言，真实 Chrome CDP）：

- 语义 HTML（标题、粗斜体/删除线/链接、嵌套列表、引用、代码、GFM 表格、行内 code/下划线）→ 正确 Markdown；被拦截的纯文本回退值没有覆盖结果。
- Google Docs CSS（含普通字重 wrapper 和嵌套 bold）→ 按预期强调、不整篇加粗、不重复。
- 无表头 Excel 表格 → GFM 表格，无 tab / 原始 HTML。
- Word 列表（带 marker span、层级、编号）→ Markdown 列表。
- 危险 HTML（script、onclick、javascript: 链接、img onerror）不执行也不进入 Markdown。
- 选区替换、纯文本/纯 Markdown 原样粘贴、只有图片的剪贴板仍嵌入 data URL 图片、预览中 `<u>` 与 `<br>` 可渲染。
- 转换 chunk 首屏不加载、首次富文本粘贴才加载；0 console error。

同时新增 `web/src/utils/clipboardPaste.test.ts`；原有 `pasteImage.test.ts`、`MarkdownDocument.test.ts`、editor-experience、responsive 回归通过。

线上验证：20261222T072148Z（`REVISION 03f5671`）上 `rich-paste-check.mjs` 27 断言通过；纯文本、图片粘贴与既有回归无变化。测试设置 DNT，无测试 site_events。
