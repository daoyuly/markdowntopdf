# 离线使用：设计与验证

日期：2026-12-22

## 使用方式

1. 在线打开 https://markdowntopdf.cn/ 并等待首屏加载完成。
2. 页面 `load` 后注册 `/sw.js`，Service Worker 在后台把整套站点资源写入 Cache Storage（首次约 21.0 MB，388 URL，含 gzip 传输折算约 8 MB）。Univer/工作表编辑器不在安装时预缓存，首次在线打开工作表时才写入运行时缓存。
3. 断网后刷新页面：应用、编辑器、预览、画图、PDF 导出、帮助页都能从缓存加载；页面底部显示「当前离线，可以继续编辑；已缓存的功能仍可使用。」
4. 在支持 PWA 的浏览器中，站点还可通过 manifest 安装为独立应用。

## 实现

| 文件 | 作用 |
|---|---|
| `web/scripts/generate-offline.mjs` | 构建后扫描 `dist/`，生成缓存版本 hash、URL 列表和 `dist/sw.js` / `dist/offline-manifest.json` |
| `web/scripts/offline-sw.template.js` | Service Worker 模板：安装预缓存、版本清理、导航回退、运行时缓存 |
| `web/src/services/offline.ts` | 仅在 `import.meta.env.PROD` 且浏览器支持 Service Worker 时，在页面 `load` 后注册 `/sw.js` |
| `web/src/components/OfflineBanner.tsx` | 监听 `online` / `offline`，离线时显示非阻塞提示 |
| `web/public/manifest.webmanifest`、`web/public/icons/*` | PWA manifest、192/512 图标和 Apple touch icon |
| `deploy/nginx/markdowntopdf.cn.conf` | `/sw.js` no-cache；为 `.webmanifest` 设置 `application/manifest+json` MIME |
| `web/scripts/offline-check.mjs` | 真实断网端到端验证脚本 |

### Service Worker 策略

- **安装**：8 并发 fetch 预缓存列表中的所有 URL，完成后 `skipWaiting()`。
- **激活**：删除旧的 `mdp-offline-*` 缓存；`clients.claim()` 立即接管页面。
- **导航请求**：网络优先；失败时先找精确缓存，再回退 `/index.html`，这样任意 SPA 路由离线也能打开。
- **同源静态资源**：Cache First（预缓存命中直接返回；未命中时 fetch 并写入运行时缓存）。
- **不处理**：跨域请求、`/api/*`、`/health`、`/sw.js`、非 GET 请求。
- **版本**：hash 包含所有预缓存文件内容，修改任意构建产物都会生成新缓存名并清掉旧缓存。
- **预缓存范围**：所有 HTML、JS（含 Excalidraw、Mermaid、i18n、PDF 生成器）、CSS、图片、KaTeX 字体与 common CJK 字体；**不预缓存**两个完整覆盖 CJK 字体（约 15 MB），它们只有在线用过或遇到罕见字时才会被运行时缓存。**也不预缓存** Univer 及工作表编辑器 chunk（`@univerjs/*`、SheetCanvas、GfmTableEditorModal、SheetEditorPage），由 `generate-offline.mjs` 读取 Vite manifest 排除；首次在线打开工作表时由同一 Service Worker 的运行时 Cache First 缓存。
- 首次访问的 FCP/LCP 不受影响：注册发生在页面 `load` 之后，下载在后台进行，不阻塞编辑器。
- 构建命令变为 `tsc && vite build && node scripts/prerender-seo.mjs && node scripts/generate-offline.mjs`。

### PWA

`manifest.webmanifest` 包含名称、`start_url: /`、`display: standalone`、主题色及 192/512 图标；`index.html` 引用 manifest、Apple touch icon。Chrome 的 `Page.getInstallabilityErrors` 返回空数组。

## 自动验证

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4178 --strictPort --host 127.0.0.1
# 另一个终端
node scripts/offline-check.mjs http://127.0.0.1:4178
# 可选：CHROME_PATH / CDP_PORT（默认 9260）
```

`offline-check.mjs` 用独立临时 Chrome profile 和 CDP 直接切换网络为离线，20 个断言：

1. Service Worker 激活并接管页面；离线 manifest 版本存在；Cache Storage 条目数与离线清单一致（≥ 348 条）。
2. 缓存中包含 `/index.html`、Editor chunk 与 common CJK 字体。
3. manifest 名称/start_url/图标正确，`<link rel=manifest>` 存在，Chrome installability errors 为空。
4. 断网后出现离线提示，再刷新仍可加载编辑器；资源来自 Service Worker；离线提示仍在。
5. 默认示例的 KaTeX 与 Mermaid 在离线状态正常渲染。
6. 离线编辑会自动保存到 localStorage。
7. 离线点击「下载 PDF」成功，PDF 有效且可提取出离线输入的文字。
8. 离线直接访问 `/help` 正常，返回编辑器后文档仍在。
9. 恢复网络后离线提示自动消失。
10. 全程 0 条 console error / 未处理异常。

最近执行：本地干净构建（`REVISION f6339a9`）20 个离线断言通过（Cache Storage 349 项，含 348 个预缓存 URL + 运行时进入的 `offline-manifest.json`）；此前线上版本（发布 `20261222T035206Z`，`REVISION 4439611`）也曾通过同套断言。

## 已知边界

- 离线能力需要先成功在线访问一次并等预缓存安装完成；首次访问完成前断网无法打开。
- 清除站点数据、换浏览器/设备、清除缓存后需要重新在线加载。
- 两个完整 CJK 字体不在预缓存范围；离线遇到 common 子集之外的生僻字并使用文字版 PDF 时会回退失败（常用字已覆盖）。
- 登录、建账号、访问本站统计页（需要后端）和百度统计仍需要网络；离线数据不会被上传，后续同步也未实现。
- 后台预缓存首次约 21 MB，未实现 `saveData` 自动跳过或手动离线包开关。
- 没在线打开过任何工作表就断网时，`/sheets` 列表仍可用，但进入 `/sheets/:id` 会提示无法加载工作表编辑器（未缓存的 chunk 由 `LazyLoadBoundary` 捕获）；先在线打开一次该工作表后即可离线继续编辑。详见 [web-sheet.md](./web-sheet.md)。
