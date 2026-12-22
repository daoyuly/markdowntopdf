# 画图能力集成：设计与验证

日期：2026-12-22

## 功能

编辑器顶部新增「画图」按钮，打开基于 **Excalidraw** 的全屏画板，可手绘矩形、箭头、文字、自由笔等图形。

- 「插入到文档」把当前画布导出为 PNG，并以 Markdown 引用式图片插入光标处：
  `![画图][mdp-drawing-xxxx]`；PNG data URL 的定义放在文档末尾，正文保持可读。
- 插图在预览中按普通 Markdown 图片渲染，也可进入 PDF 导出。
- 每个文档在 localStorage 记住最近一次画图场景；关闭画板、刷新页面后再打开可继续编辑。
- 新插入的每张画图同时绑定自己的图片 label 场景；在预览中点击该图片或右上角「编辑画图」可重新打开这张图片的 Excalidraw 场景，并「更新图片」原地替换原 PNG（详见 `docs/drawing-edit.md`）。
- 空画布点击「插入到文档」显示提示；导出异常显示错误提示，画板保持打开。
- 画板界面语言跟随站点语言（Excalidraw 不支持的 5 种语言回退英文）。

## 技术实现

| 文件 | 作用 |
|---|---|
| `web/src/components/DrawingModal.tsx` | `React.lazy` 按需加载；Excalidraw 画板、场景缓存、PNG 导出、i18n 语言映射 |
| `web/src/components/Editor.tsx` | 「画图」按钮、懒加载 Suspense、引用式图片插入（正文标记 + 文档末尾 data URL 定义） |
| `web/src/components/MarkdownDocument.tsx` | 允许 `data:image/png;base64`，用严格正则只放行该形状的图片来源 |
| `web/src/i18n/locales/*.json` | 28 种语言新增 6 个 `drawing.*` 文案 |
| `web/package.json` / `package-lock.json` | 加入 `@excalidraw/excalidraw@0.18.1`；固定旧 `@types/d3-dispatch@3.0.6` 以兼容项目的 TypeScript 4.9 |

### 安全与性能

- `rehype-sanitize` 仅为图片 `src` 增加 `data` 协议；`transformImageUri` 只放行 `^data:image/png;base64,[A-Za-z0-9+/=]+$`，其他 URL 继续走 react-markdown 默认 `uriTransformer`。
- Excalidraw 全部在动态 `DrawingModal` chunk 内。本轮构建结果：
  - `DrawingModal` chunk：1,135.38 kB / gzip 359.87 kB，CSS 144.88 kB / gzip 22.91 kB
  - 入口 JS 仍约 148.7 kB（gzip 53.9 kB），首页不会下载画图 chunk。
- 场景存于 `mdp_drawing_scene_v1:<documentId>`，仅在编辑器打开时按需加载。

## 自动化验证

脚本：`web/scripts/drawing-integration-check.mjs`

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4173 --strictPort --host 127.0.0.1
node scripts/drawing-integration-check.mjs http://127.0.0.1:4173
# 可选：CHROME_PATH / CDP_PORT（默认 9252）
```

脚本用临时 Chrome profile 完成真实点击与鼠标拖拽，并捕获 console error / 未处理异常。本轮本地 preview 与线上 `https://markdowntopdf.cn` 均跑通这 19 个断言（线上为发布 `deaf2b7` 之后）。

1. 编辑器暴露画图按钮；点击后懒加载 Excalidraw 成功。
2. Excalidraw 工具栏跟随站点中文界面（显示「矩形」等中文标签）。
3. 空画布插入给出提示，画板不关闭。
4. 选中矩形工具后拖拽画出图形。
5. 点击插入后画板关闭，文档出现引用式图片 `![画图][mdp-drawing-…]`，PNG data URL 出现在引用定义中。
6. PNG 数据长度约 10.5 KB（本次一个 392×175 的矩形）；插入后焦点回到编辑器。
7. 预览中图片实际解码出自然宽高（>100×50 像素），来源为 PNG data URL。
8. 点击「下载 PDF」后生成 PDF，`pdfimages -list` 能看到插入的 392×175 图像。
9. 刷新页面后引用图片与 data URL 仍在。
10. 文档的 `mdp_drawing_scene_v1:<id>` 保存了包含 rectangle 元素的场景；关闭后重新打开可读取原场景。
11. 全程 0 条 console error / 运行时异常。

线上首次 PDF 导出来自全新 profile（无缓存，要下载字体子集和画图懒加载 chunk）；脚本将 PDF 下载等待上限从 30 秒调整到 120 秒后通过。后续可继续观察冷启动导出耗时。

## 已知边界

- 「画图」新建按钮仍从文档最近一次画板场景继续；每张新插入的画图另有独立场景，可在预览中点击图片重新编辑并替换原 PNG。升级前插入、没有独立场景的旧图片会回退到文档最近一次场景并显示提示。
- PNG 以 data URL 存放在 Markdown 里；一张简单图形约 10 KB 左右，复杂大图会占用 localStorage 配额（出现配额错误时已有提示），大画布可先拆分或清理旧图。
- Excalidraw 的嵌入素材/协作等高级功能仍走其默认 UI；离线或第三方字体加载不可用时行为取决于 Excalidraw 自身。
- 文档末尾的引用定义要求文档结构正常；如果文档末尾是未闭合的代码围栏，插入的引用定义可能被当作代码。可在插入后检查预览。
