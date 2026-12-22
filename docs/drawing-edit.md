# 从文档中重新编辑画图

日期：2026-12-22

## 功能

预览中，由「画图」插入的图片右上角显示「编辑画图」按钮。点击图片或按钮会重新打开该图片对应的 Excalidraw 场景；修改后点击「更新图片」会用新导出的 PNG **原地替换**同一个 Markdown 图片引用定义，不新增图片、不改变引用标签、alt 文本和正文顺序。

- 新建画图仍然使用文档最近一次场景；每个新插入的图片还会额外保存自己的场景。
- 编辑图片时优先加载该图片自己的场景，而不是文档最新场景。
- 对升级前插入、没有单独场景的旧图片：回退加载文档最近一次场景，并在画板顶部提示。保存或关闭后会把当前场景绑定到该图片（提示文案说明这一点）。
- 如果既没有图片场景也没有文档场景：打开空白画板并提示，保存后会替换这张图片。
- 表格、普通图片等非画图引用不受影响；PDF 导出不出现编辑按钮。
- 「编辑画图」弹窗标题、说明和按钮与新建模式不同（更新图片/取消/关闭），使用同一套 Excalidraw；仍然支持懒加载与 28 种语言。

## 数据流

### 场景存储

- 文档最近场景：`mdp_drawing_scene_v1:<documentId>`（沿用旧 key，供新建画图使用）。
- 图片专属场景：`mdp_drawing_scene_v1:<documentId>:<mdp-drawing-label>`。
- 新建插入时，导出成功后把当前场景同时写入文档最新场景和该图片专属场景。
- 编辑重新打开时读图片专属场景；不存在时读文档最新场景并记录 legacy 状态。画板关闭时沿用原行为持久化最新场景，编辑模式会绑定图片专属 key。
- 仍保存原有 `viewBackgroundColor` / `gridSize` / `files` 等 Excalidraw initialData 字段。

### Markdown 回写

`web/src/utils/drawingReferences.ts` 的 `replaceDrawingReferenceData(content, label, dataUrl)`：

- 只在 Markdown 中查找 `[mdp-drawing-…]: data:image/png;base64,…` 这条引用定义；
- 仅替换该行的 PNG data URL，保留图片引用 `![…][mdp-drawing-…]`、alt、其它图片定义、行数和所有其他文档内容；
- 严格校验 label 形状与 PNG data URL 形状，失败返回 `null`，不静默写入；
- `Editor.insertDrawing` 在编辑模式返回布尔值；失败时画板不关闭并显示 `drawing.writeFailed` 提示。

### 点击入口

- `MarkdownDocument` 用 remark 插件为 `imageReference` 增加 `data-drawing-label` 属性（sanitize 白名单同时接受 `data-drawing-label` / `rehype-raw` 后的 `dataDrawingLabel`）。
- 只有 preview 且 `onEditDrawing` 回调存在、图片 src 是 PNG data URL 时，才把图片包在 `<button type="button" data-drawing-edit="…">` 中；按钮带 i18n title 与 aria-label，右上角显示「编辑画图」。PDF 渲染绝不生成按钮。
- `MarkdownPreview` → `Editor` 把 label 传入 `drawingSession: { mode: 'edit', label }`；新建按钮使用 `{ mode: 'new', label: createDrawingLabel() }`。Editor 的 `insertDrawing` 根据模式插入新图片或替换原定义。
- `DrawingModal` 新增 `drawingId`、`editing` 属性，`onInsert` 返回 boolean；`Editor` 的 `insertDrawing` 在编辑模式调用 `replaceDrawingReferenceData(useEditorStore...content, label, dataUrl)` 后 `setContent`，不会移动光标或追加新图。

## 自动化验证

新增脚本：`web/scripts/drawing-edit-check.mjs`

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4178 --strictPort --host 127.0.0.1
node scripts/drawing-edit-check.mjs http://127.0.0.1:4178
# 可选：CHROME_PATH / CDP_PORT（默认 9253）
```

23 个断言：

1. 画图并插入后生成引用图片与 per-image 场景（1 个矩形）。
2. 预览出现带「编辑画图」文字、title、aria-label 的编辑按钮。
3. 点击打开编辑弹窗：`data-drawing-id` 为原 label，标题/提示/「更新图片」按钮正确，无 fallback 警告。
4. 在编辑画板再画一个矩形并更新：原定义 data URL 变化、仍有且仅有一个图片引用/定义、alt 与 label 保留、没有新增 `mdp-drawing-` 引用，per-image scene 变为 2 个矩形，预览显示新 PNG。
5. 删除 per-image 场景模拟旧数据：点击显示 legacy 提示、加载最近场景，关闭后重新绑定到 label。
6. 全程 0 console error。

关联单测：

- `web/src/utils/drawingReferences.test.ts`：替换目标定义、保留其它定义/引用、非法 label/data URL 返回 null。
- `web/src/components/MarkdownDocument.test.ts`：引用标签经 sanitize 保留；preview 生成编辑按钮与可访问名称；PDF 不含编辑按钮。
- 原有 `drawing-integration-check.mjs` 19 断言仍通过。

线上验证：线上最终版本 `20261222T060556Z`（`REVISION 2ce6051`，与并行粘贴图片提交合并）上，`drawing-edit-check.mjs` 23 断言与 `drawing-integration-check.mjs` 19 断言均通过，0 console error；`pasteImage.test.ts` 也通过。编辑功能首次发布为 `20261222T060410Z`（`REVISION 8d907c8`），合并后已重新发布。测试产生的 page_view 已清理。

## 边界

- 旧图片没有保存独立场景时只能回退到文档最近一次场景；如果有多个老图片，无法精确恢复各自原始场景，提示文案会说明这一点。
- 场景仍保存在当前浏览器的 localStorage；跨浏览器/设备不会带过去。
- 不改变 Excalidraw 内嵌素材/协作等能力，也不支持在单个画板里同时拆出多张不同图片；每次保存只替换当前点击的那张引用。
