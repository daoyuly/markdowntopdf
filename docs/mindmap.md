# 思维导图功能

日期：2026-12-22

## 功能

编辑器顶部视图栏新增「思维导图」标签。它在浏览器内把当前文档的 Markdown 结构转换为可交互的思维导图：

- 取 Markdown 的标题层级和列表结构（Markmap 也会展示表格、代码块等结构节点），普通段落不进入导图。
- 文档第一个 H1 作为中心主题；没有 H1 时用文档名作为中心主题。
- 支持拖动平移、滚轮缩放、点击节点折叠/展开分支。
- 「适配视图」重新把整张图放进画布；「下载 SVG」导出当前思维导图为矢量 SVG。
- 内容为空时显示空状态并禁用按钮；导图视图是懒加载 chunk，不进入首屏包。
- 可随时切回编辑器，段落、光标、撤销历史和滚动状态沿用已编辑视图的缓存机制。

## 实现

| 文件 | 作用 |
|---|---|
| `web/src/components/MindMapView.tsx` | Markmap 渲染、视图适配、SVG 下载、空状态/错误状态 |
| `web/src/components/Editor.tsx` | `viewMode: 'editor' \| 'preview' \| 'mindmap'`；视图栏的「思维导图」按钮；懒加载 MindMapView |
| `web/src/i18n/locales/*.json` | 28 种语言的 5 个 `mindmap.*` 文案 |
| `web/package.json` / lock | `markmap-lib@0.18.13`、`markmap-view@0.18.13` |

技术细节：

- `new Transformer(builtInPlugins.filter(...frontmatter))` + `transformer.md.set({ html: false })`：只使用 Markmap 的标题/列表转换与 frontmatter 去除，**禁用 Markdown 原始 HTML**，避免向 SVG 节点注入脚本或事件属性。
- Markmap 的列表容器是 content 为空、children 为条目的节点；渲染前递归压平这些空容器，只留下真实标签的树。
- 使用 `autoFit: true` 且限制节点宽度，画布缩放时自动适配；外层使用 `min-h-0` 防止在 flex 布局中无限增高。
- `<svg>` 初始 `viewBox="0 0 800 600"`：避免 Markmap 的 ResizeObserver 回调在快速切换视图销毁图表后读取无尺寸的 SVG，触发 D3 `SVGLength` 的 `NotSupportedError`（已在快速切换测试中复现并修复）。
- 下载时克隆 SVG、补 `xmlns` 与宽高，通过 Blob URL 触发下载；不改动原视图。
- 包体：`MindMapView` 懒加载 chunk 370.25 kB（gzip 146.73 kB），首页不会下载。

## 自动化验证

脚本：`web/scripts/mindmap-check.mjs`

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4178 --strictPort --host 127.0.0.1
node scripts/mindmap-check.mjs http://127.0.0.1:4178
# 可选：CHROME_PATH / CDP_PORT（默认 9268）
```

27 个断言通过：

1. 点击「思维导图」后标签为激活状态；`MindMapView` chunk 首次点击才加载。
2. 9 个 Markdown 标题/列表节点全部出现在 SVG 中（产品规划 → 需求/设计/开发 → 用户调研、竞品分析、原型设计、前端、后端）。
3. 「适配视图」可点击；「下载 SVG」生成了可解析的 SVG，并包含中心主题和分支文字。
4. 含 `<img onerror>`、`<script>` 的 Markdown 不执行脚本、不把 img 注入 SVG，而安全文字节点仍照常显示。
5. 空文档显示 `markdown.empty` 空状态、不渲染空 SVG，适配/下载按钮禁用。
6. 从导图切回编辑器后修改内容，再开关导图能看到新节点；切回编辑器文档内容与撤销/滚动缓存一致。
7. 连续 10 次快速切换「编辑器 ↔ 思维导图」（夹带适配操作与不同延迟）不产生异常；全程 0 console error。

线上验证：发布 `20261222T043155Z`（`REVISION a738c96`）后用同套 27 断言运行通过，0 console error（测试产生的 1 条 page_view 已清理）。首次线上回归时发现快速切换会导致 D3 `SVGLength` 的 `NotSupportedError`，已用初始 `viewBox` 修复后重新验证。

同时确认现有 Mermaid 渲染器可以直接渲染 ` ```mermaid mindmap ` 语法（预览中生成 mindmap SVG）；因此用户也可以在正文里写 Mermaid 思维导图代码块并随 PDF 导出。新标签是「当前文档大纲 → 交互式思维导图」的独立视图。

## 边界

- 导图只表达文档结构（标题/列表/表格/代码块等 Markmap 支持的块）；普通段落与行内排版不进入导图。
- 当前「下载 SVG」不会自动把导图插入 Markdown 文档或 PDF；需要随文档导出时，可使用正文中的 ` ```mermaid mindmap ` 代码块。
- 导图不持久化单独的布局、折叠状态或缩放位置；切换视图后会按当前文档重新生成并适配。
