# 编辑体验测试与验收方案

日期：2026-12-22

## 1. 目标

验证用户在编辑器里能「打开即可输入、选区不丢、操作可撤销、保存不丢字、切换文档不串状态」。
范围是编辑器的交互与状态，不重复验证 Markdown 渲染（见 `MarkdownDocument.test.ts` 与 `mdp-md-format-test`）。

本轮优先解决的高频编辑问题：

| 问题 | 修复 |
|---|---|
| 按 Tab 会离开编辑器 | 增加 `indentWithTab`：Tab 缩进、Shift+Tab 反缩进 |
| 按 Ctrl/Cmd+S 会打开浏览器保存页面对话框 | 绑定 `Mod-s`，立即 `flushWorkspaceSave()` 并显示已保存状态 |
| 点工具栏按钮后选区/焦点丢失，要继续输入得重新点编辑器 | 工具栏 `mousedown` 阻止抢焦点，动作执行后保持选区并 `view.focus()` |
| 切换文档或预览/编辑模式时，撤销历史与滚动位置被重置 | 在当前编辑器组件内按文档缓存 `EditorState` 与滚动位置；切换回来时恢复，且文档内容不一致时不复用旧状态 |
| 新建文档或切换文档后，编辑器没有自动获得焦点 | 编辑器创建/切换后聚焦 |
| 工具栏图标按钮只有 title；编辑/预览/全屏没有状态语义 | 工具栏按钮补充本地化 `aria-label`；切换按钮补充 `aria-pressed` |

## 2. 自动化测试

脚本：`web/scripts/editor-experience-check.mjs`（Node 22+，使用标准 WebSocket 连接 Chrome CDP，无需额外 npm 包）。

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4173 --strictPort --host 127.0.0.1
# 另一个终端
node scripts/editor-experience-check.mjs http://127.0.0.1:4173
# 可选：CHROME_PATH=... CDP_PORT=9238
```

### 自动化场景（27 个断言）

| 编号 | 场景 / 操作 | 预期 | 本轮结果 |
|---|---|---|---|
| E01 | 首屏加载完成 | `.cm-content` 获得焦点，boot-screen 已移除 | 通过 |
| E02 | 点击新建文档 | 文档变为空并自动聚焦编辑器 | 通过 |
| E03 | 在空白文档输入文本 | 内容同步为输入结果 | 通过 |
| E04 | Cmd+Z / Cmd+Shift+Z | 撤销/重做输入 | 通过 |
| E05 | 输入后立即 Cmd+S | 不等 400ms 防抖，localStorage 立即写入最新内容，显示已保存 | 通过 |
| E06 | 行首 Tab / Shift+Tab | 行首缩进 2 空格 / 还原，焦点仍在编辑器 | 通过 |
| E07 | 输入 `- item` 后回车 | 自动续行 `- ` | 通过 |
| E08 | Cmd+F 输入搜索词 | CodeMirror 搜索面板打开、匹配 2 处、Esc 后关闭并归还焦点 | 通过 |
| E09 | 选中 `world` 后真实点击「粗体」按钮 | 变为 `**world**`，选区仍为 `world`，焦点留在编辑器，可撤销 | 通过 |
| E10 | 文档 A 输入 → 切文档 B → 切回 A | A 的内容仍在，Cmd+Z / Cmd+Shift+Z 仍有效 | 通过 |
| E11 | 长文档输入 → 滚动 700px → 切预览 → 切回 | 滚动位置与撤销历史恢复 | 通过 |

脚本同时监听 `Runtime.exceptionThrown` 与 `console.error`，本轮运行 0 条异常。

本轮执行记录（2026-12-22）：本机 `vite preview` 与线上 `https://markdowntopdf.cn` 均跑完上述断言，全部通过，0 条异常。

## 3. 回归核对

每次编辑体验改动后重跑：

- `mdp-i18n-smoke`：28 种语言、切换与持久化
- `mdp-smoke-flow`：新建/切换/重命名/删除文档、本地自动保存
- `mdp-selection-check`：拖拽、双击/三击、行号点击/拖选、Shift 扩展、Ctrl+L 选行
- `mdp-default-sample-test`：默认 Markdown 示例的预览渲染
- `mdp-info-pages-test`：帮助 / 服务协议 / 隐私政策 / 页脚链接
- `mdp-seo-geo-test`：每路由 title / canonical / robots / JSON-LD
- `mdp-md-format-test`：富 Markdown 的 PDF 导出与回退
- 单元测试：`locales`、`localDocuments`、`watermarkLayout`、`pdfPagination`、`editorStore`、`watermarkStore`、`textPdfOptions`、`MarkdownDocument`、`pageSeo`
  - 运行 MarkdownDocument 测试的 esbuild 需加 `--loader:.css=empty --loader:.woff=empty --loader:.woff2=empty --loader:.ttf=empty`（MarkdownDocument 现在直接引入 KaTeX/highlight 样式）

上述回归在本轮均通过。

## 4. 手工 / 探索性验收

- [ ] Windows / Linux 上 Ctrl+S、Ctrl+Z、Ctrl+Shift+Z、Ctrl+F（脚本在 macOS 上是 Cmd）
- [ ] Safari / Firefox 的焦点、选区与滚动恢复
- [ ] 中文 IME 组词中不丢字，组词结束后可正常撤销
- [ ] 触屏设备软键盘弹出时光标可见，工具栏操作后键盘不收起
- [ ] 键盘 Tab 可到达工具栏；Enter/Space 可触发
- [ ] 1MB 文档持续输入的帧率与内存
- [ ] localStorage 配额不足时仍提示「自动保存失败」，内容留在编辑器内

## 5. 已知边界

- 撤销历史和滚动缓存只活在当前页面会话中；刷新页面后撤销历史清空（文档内容仍由 localStorage 自动保存）。
- 编辑器缓存按文档保存 `EditorState`；大量超长文档逐篇切换时的内存占用尚未压测。
- CodeMirror 搜索面板文案仍为内置英文（后续可接 i18n）。
- 未做多标签页冲突合并；两个标签页同时编辑同一文档仍可能后写覆盖先写。
