# 思维导图功能

日期：2026-12-22

## 功能

编辑器顶部视图栏新增「思维导图」标签。它在浏览器内把当前文档的 Markdown 结构转换为可交互的思维导图：

- 取 Markdown 的标题层级和列表结构（Markmap 也会展示表格、代码块等结构节点），普通段落不进入导图。
- 文档第一个 H1 作为中心主题；没有 H1 时用文档名作为中心主题。
- 支持拖动平移、滚轮缩放、点击节点的折叠圆点展开/收起分支。默认显示到第二级（根、二级节点都可见），**第二级节点默认折叠**；更深子节点要展开对应分支后才显示。
- 点击标题/列表节点会高亮选中；双击节点或点击「编辑节点」可修改节点文字。「添加子节点」「删除节点」会作用于选中的节点；「删除节点」删除该节点及完整子树，根节点不能删除。
- 编辑直接回写 Markdown 原文：保留原有 `#` 前缀、列表缩进/编号/任务标记、ATX 收尾 `#` 与行内 Markdown（如 `**粗体**`），随后由既有 400ms 自动保存持久化；表格、代码块、图片等非标题/列表节点只读。
- 「适配视图」重新把整张图放进画布；「下载 SVG」导出当前思维导图为矢量 SVG。
- 内容为空时显示空状态并禁用按钮；导图视图是懒加载 chunk，不进入首屏包。
- 可随时切回编辑器，段落、光标、撤销历史和滚动状态沿用已编辑视图的缓存机制。

## 实现

| 文件 | 作用 |
|---|---|
| `web/src/components/MindMapView.tsx` | Markmap 渲染、选中/编辑弹窗、改写动作、视图适配、SVG 下载、空状态/错误状态 |
| `web/src/utils/mindmapEditing.ts` | 按 SourceLines 的行号定位标题/列表项，替换标签、插入子节点、计算标题 section 范围并删除 |
| `web/src/components/Editor.tsx` | `viewMode: 'editor' \| 'preview' \| 'mindmap'`；视图栏的「思维导图」按钮；懒加载 MindMapView |
| `web/src/i18n/locales/*.json` | 28 种语言的 15 个 `mindmap.*` 文案（含编辑弹窗、提示） |
| `web/package.json` / lock | `markmap-lib@0.18.13`、`markmap-view@0.18.13` |

技术细节：

- `new Transformer(builtInPlugins.filter(...frontmatter | sourceLines))` + `transformer.md.set({ html: false })`：只使用标题/列表转换、frontmatter 去除与 `sourceLines` 行号元数据，**禁用 Markdown 原始 HTML**，避免向 SVG 节点注入脚本或事件属性。
- Markmap 的列表容器是 content 为空、children 为条目的节点；渲染前递归压平这些空容器，只留下真实标签的树。
- `Markmap.create` 传 `initialExpandLevel: 2`。Markmap 0.18.13 的 `state.depth` 实际从 1 开始（根节点是 1），因此根默认展开、二级节点带 `fold=1` 并保留折叠圆点，点击后仍用 Markmap 自带逻辑展开；切换视图重建导图时会重新应用该默认折叠。
- 使用 `autoFit: true` 且限制节点宽度，画布缩放时自动适配；外层使用 `min-h-0` 防止在 flex 布局中无限增高。
- `<svg>` 使用数值 `width="800" height="600"`（CSS 的 `w-full h-full` 覆盖显示尺寸）：既避免 Markmap 的 ResizeObserver 回调在快速切换视图销毁图表后读取无尺寸 SVG 触发 D3 `SVGLength` 的 `NotSupportedError`，也不破坏 `fit()` 按 `getBoundingClientRect` 计算的缩放；固定 viewBox 会让深层分支超出画布，已测试并改回数值尺寸。
- 下载时克隆 SVG、补 `xmlns` 与宽高，通过 Blob URL 触发下载；不改动原视图。
- 编辑动作基于 `payload.lines` 的 0-based `start,end` 行号：标题只改 ATX 文本段，列表项只改行内文本段，保留标记/缩进；标题删除范围用“下一个同级或更高级标题”计算，并跳过 fenced code 里的伪标题。
- 添加子节点会生成候选 Markdown 并重新跑 Markmap 解析：只有原有节点计数全部保留且节点数恰好 +1 的候选才写回。这样标题带列表时优先选列表子节点，带子标题时选下一级标题，避免 Markmap 的“标题/列表混合同级子节点会丢失”限制导致原节点消失。所有候选都失败时弹窗显示写回失败。
- 双击监听使用 `onDoubleClickCapture`：Markmap 在自己的 foreignObject 上 `stopPropagation()`，普通冒泡监听收不到；选中用 `map.setHighlight` 高亮，切回编辑/重新解析时清空选中。
- 包体：`MindMapView` 懒加载 chunk 376.72 kB（gzip 149.11 kB），首页不会下载。

## 自动化验证

脚本：`web/scripts/mindmap-check.mjs`

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4178 --strictPort --host 127.0.0.1
node scripts/mindmap-check.mjs http://127.0.0.1:4178
# 可选：CHROME_PATH / CDP_PORT（默认 9268）
```

当前 30 个断言通过：

1. 点击「思维导图」后标签为激活状态；`MindMapView` chunk 首次点击才加载。
2. 9 个 Markdown 标题/列表节点全部出现在 SVG 中（产品规划 → 需求/设计/开发 → 用户调研、竞品分析、原型设计、前端、后端）。
3. 「适配视图」可点击；「下载 SVG」生成了可解析的 SVG，并包含中心主题和分支文字。
4. 含 `<img onerror>`、`<script>` 的 Markdown 不执行脚本、不把 img 注入 SVG，而安全文字节点仍照常显示。
5. 空文档显示 `markdown.empty` 空状态、不渲染空 SVG，节点动作与适配/下载按钮均禁用。
6. 从导图切回编辑器后修改内容，再开关导图能看到新节点；切回编辑器文档内容与撤销/滚动缓存一致。
7. 连续 10 次快速切换「编辑器 ↔ 思维导图」（夹带适配操作与不同延迟）不产生异常；全程 0 console error。

线上验证（编辑功能上线前）：发布 `20261222T043155Z`（`REVISION a738c96`）后用同套 27 断言运行通过，0 console error（测试产生的 1 条 page_view 已清理）。该版本曾用初始 `viewBox` 修复快速切换的 D3 `SVGLength NotSupportedError`；后来的编辑测试发现固定 viewBox 会让 `fit()` 的缩放失真、深层节点移出画布，现已改为数值 `width`/`height`，并通过 36 断言编辑回归中的“初始节点全部在画布内”断言。

线上验证（编辑版）：发布 `20261222T053147Z`（`REVISION 210b6ef`）后，`mindmap-edit-check.mjs` 的 33 个断言与 `mindmap-check.mjs` 的 27 个断言都在线上通过，0 console error（测试产生的 2 条 page_view 已清理）。当前编辑回归增加折叠断言后为 36 断言。

同时确认现有 Mermaid 渲染器可以直接渲染 ` ```mermaid mindmap ` 语法（预览中生成 mindmap SVG）；因此用户也可以在正文里写 Mermaid 思维导图代码块并随 PDF 导出。新标签是「当前文档大纲 → 交互式思维导图」的独立视图。

### 编辑与回写检查（`web/scripts/mindmap-edit-check.mjs`）

36 个断言，本地通过：

- 选中高亮；根节点删除禁用；编辑/添加按钮状态正确。
- 双击节点打开弹窗（foreignObject 上的事件也能触发）；弹窗保留原始行内 Markdown；改写标题/列表项后，导图与 Markdown 文档同步。
- 添加子节点：带列表的标题自动生成列表子项且原 7 个节点全部保留；添加到列表项得到正确缩进；带子标题的标题生成下一级标题并保持整个 section。
- 删除列表项会保留兄弟；删除标题会删除整段 section 及子树；不相关标题保留。
- 取消/空输入/Escape 不改变文档；根节点不能删除；代码块等非标题/列表节点不能编辑，也不能通过双击打开弹窗。
- 全程 0 console error；初始自动适配后所有节点都在 SVG 画布内。

默认折叠验证（`web/scripts/mindmap-fold-check.mjs`，16 断言）：二级分支默认只显示节点本身、三级/四级/五级子节点隐藏；根未折叠；点击二级折叠圆点展开三级（三级仍折叠），再逐级展开到五级；另一个二级分支也单独展开；切换到编辑器再回来会恢复默认二级折叠；0 console error。`mindmap-check.mjs` 30 断言仍通过（初始先验证二级折叠，再展开验证全部 9 个节点），`mindmap-edit-check.mjs` 36 断言仍通过且涉及深层节点的操作会先展开折叠分支再执行。

单测：`web/src/utils/mindmapEditing.test.ts`（标题/列表行定位、前缀与收尾 `#` 保留、重名子项/缩进、section 范围、fenced code 跳过、空文本/非法文本拒绝、删除 subtree）。

## 边界

- 导图只表达文档结构（标题/列表/表格/代码块等 Markmap 支持的块）；普通段落与行内排版不进入导图。
- 当前「下载 SVG」不会自动把导图插入 Markdown 文档或 PDF；需要随文档导出时，可使用正文中的 ` ```mermaid mindmap ` 代码块。
- 节点编辑只支持标题和列表项，不支持拖拽改层级/排序；Setext 标题（`===` 下划线式）和表格、代码块、图片等节点只读。
- 导图不持久化单独的布局、折叠状态或缩放位置；切换视图后会按当前文档重新生成并适配，并恢复为二级默认折叠。
