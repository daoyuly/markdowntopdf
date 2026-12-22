# 性能优化：首屏预加载与按需预取

日期：2026-12-22

## 发现

1. `web/scripts/prerender-seo.mjs` 仍按 `manifest['src/components/Editor.tsx']` 查找编辑器入口。本轮构建中 Vite 把该动态条目输出为 `_Editor-<hash>.js`（没有源路径 key，只有 `isDynamicEntry: true` 和 `file`），因此 `dist/index.html` 只剩 React vendor 的 `modulepreload`，**没有实际预加载 Editor chunk**；编辑器只能等主脚本执行后才发现，冷启动/弱网下会多等一段。
2. Preview、思维导图、演示和画图四个视图都由 React.lazy 在点击时才发现。这是正确的首屏隔离，但鼠标移到按钮上时常常还要再等下载与解析。
3. 主入口和四个视图 chunk 都不能提前全部加载：当前构建首屏主入口约 167KB（gzip 61KB）、Editor 628KB（gzip 210KB）；Preview 依赖的 MarkdownDocument 538KB（gzip 151KB）、MindMapView 377KB（gzip 149KB）、DrawingModal 1.14MB（gzip 360KB）、SlidesView 13KB（gzip 5KB）。

## 修改

- `web/scripts/prerender-seo.mjs`：先按原 source key 查；找不到时按 `isDynamicEntry` + 文件名 `/(?:^|\/)Editor-[^/]+\.js$/` 兼容 hashed manifest key；为首页注入真实的 Editor `modulepreload`（信息页不注入）。
- `web/src/components/Editor.tsx`：把四个 lazy loader 提成具名函数；`prefetchView(loader)` 在 `onPointerEnter` / `onFocus` 时调用 `import()`，缓存 promise 由 lazy 复用。只预取，不切换视图，不影响首屏。
- 没有改首屏主入口的 chunk 划分，也没有给非首屏视图加 `modulepreload`；不引入新依赖。

## 验证

新增：`web/scripts/performance-check.mjs`（17 断言）

- 首页 HTML 含 Editor `modulepreload` 并保留 vendor preload；首屏后 4 个重型视图 chunk 均尚未请求。
- 带 `Network.setCacheDisabled` 时 Editor 请求早于 DCL 开始（本轮实测 13ms vs DCL 41ms）。
- 用真实鼠标事件悬停 Preview 后 MarkdownPreview 被请求，且视图仍是编辑器；重复悬停不会重复下载；聚焦思维导图按钮触发 MindMapView 预取。
- 0 console error。

## 基准观察

CDP `Network.emulateNetworkConditions`（1.6 Mbps 下行、100ms RTT、缓存禁用、独立 profile）多次采样：

- 修复前（无 Editor preload）：`editorReadyMs` 约 2.12s；修复后约 2.01s，编辑器可交互提前约 0.1s。
- 代价：首屏会并行下载约 208KB gzip 的 Editor，弱网下应用内容首帧约 0.86s → 1.15s；boot-screen 的 FCP 仍约 0.38–0.42s。若未来以 LCP 为唯一目标，应改为按连接速度决定是否预加载（本轮先恢复原设计并保留实测备注）。

线上验证：最终发布 `20261222T070232Z`（`REVISION 2f61bc1`）上，17 断言 `performance-check.mjs`、editor-experience、mindmap、responsive、offline 回归全部通过，0 console error。测试设置 DNT，未产生测试 site_events。

## 关联

- `README.md` 性能与质量验证部分同步说明。
