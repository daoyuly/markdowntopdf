# 前端 Web 表格（Univer）：实现与验证

日期：2026-12-22  
状态：已实现并验证。范围为已确认的 P1，多人实时协同和 `.xlsx` 导入导出不在本期。

方案与选型依据见 [web-sheet-collaboration.md](./web-sheet-collaboration.md)。

## 已确认范围

- 编辑器里的表格和独立工作表**共用同一份 SheetDoc 数据**；
- 编辑器内 GFM 表格只写回**值和列对齐**；
- **不做**多人实时协同，**不做** `.xlsx` 导入/导出；
- 同浏览器多个标签页之间通过 BroadcastChannel 更新；不上传。

## 使用方式

### 独立工作表

- 左侧栏新增「工作表」入口，进入 `/sheets`。列表支持新建、打开、复制引用和删除。
- `/sheets/:id` 是独立编辑页：基于 Univer 的核心表格能力（公式、数字格式、样式、合并、冻结、列宽、多个 sheet 等）。
- 标题可原地修改；编辑自动保存到 IndexedDB；页面顶栏显示已保存时间、`复制引用`、`返回编辑器` 和删除按钮。
- 删除被文档引用的工作表时会提示引用数量；删除后，文档中的引用块退回显示 Markdown 里的回退快照。
- 同浏览器另一个标签页也在编辑同一张表时，后到的更新会让当前页显示「已在其他标签页更新 / 重新载入」；不会静默覆盖。`revision` 的检查和写入在同一个 IndexedDB 事务里完成，两个标签页不会都按同一旧 revision 写入。

### 编辑器内插入工作表

- 编辑视图的格式工具栏新增表格图标「插入工作表」。选择已有工作表，或在选择器里新建后插入。
- 光标处插入一个引用块（`sheet` fenced code block），并生成回退 GFM 表。
- 切到「预览」后，块显示为工作表卡片：标题、区域、当前值、`打开编辑` 按钮。数据取自 SheetDoc 的 `preview`，所以独立页修改后这里会更新。
- 点击 `打开编辑` 在新标签页打开 `/sheets/:id`；不需要经过登录。

### 用 sheet 编辑器编辑 GFM 表格

- 预览中的每个 GFM 表格右上角出现「用表格编辑」。
- 打开全屏的 Univer 编辑弹层（带 Univer 的表格界面），编辑后点「保存到 Markdown」：
  - 只把**值**和**列对齐**写回原表格；
  - 未修改的行/分隔行保持原字节，只有改动的行被重新生成；
  - 保留原有的 `:---` / `:---:` / `---:` 对齐；
  - 写入通过 CodeMirror transaction，保存后切回编辑器，撤销可以恢复原表。
- 单元格内容按原始 Markdown 文本处理：`**粗体**`、链接、行内代码等不会被转成富文本，原样留在单元格文字里。
- 输入了公式、合并或富文本内容时，保存前会确认「只写回值和列对齐」；公式只写回当前显示结果。
- 弹层文字明确说明列对齐来自分隔行；当前版本没有专门的网格对齐按钮，要修改对齐可直接改 Markdown 的分隔行。

### 工作表引用块语法

````md
```sheet id="sht_7f3c9a"
| 科目 | 金额 |
| --- | ---: |
| 收入 | 100 |
| 成本 | 60 |
```
````

- `id` 必填，必须是 `sht_` 之类由应用生成的 ID（`SHEET_ID_PATTERN`）。
- 可选 `range="A1:C3"`；有 range 时把预览切片到该区域。
- fenced block 的内容是插入/保存时生成的**回退 GFM 表**，不是权威数据源。真正的快照在 `SheetDoc.snapshot`。
- SheetDoc 缺失（被删、只拿到导出的 md、另一台设备）时显示回退表并提示；不丢内容。
- 导出全部时，会按当前 SheetDoc 的 `preview` 刷新正文里的回退表（只影响导出内容，不改写原文档）。
- 没有启用旧式 HTML/内联 JSON；继续走 commonmark fenced code，其他 Markdown 工具至少可把它当代码块处理。

## SheetDoc 数据与存储

```ts
interface SheetDocument {
  schemaVersion: 1
  id: string                 // 'sht_' + UUID；写进 Markdown 引用块
  title: string
  revision: number           // 每次保存 +1，用于本机多标签页冲突检测
  snapshot: IWorkbookData    // Univer 官方 workbook 快照
  preview: {
    rows: string[][]
    alignments: ('left' | 'center' | 'right' | 'none')[]
    range: string            // 已用区域的 A1 表示
    totalRows: number
    totalColumns: number
    truncated: boolean
  }
  createdAt: number
  updatedAt: number
}
```

- IndexedDB 数据库 `mdp_sheets_v1`，object store `sheets`（keyPath `id`）。没有把工作表加入 `mdp_workspace_v1`，避免占用 localStorage 配额；也没有新增同步接口。
- 启用前没有旧表数据，`schemaVersion !== 1` 或结构不合法的记录会被忽略（不猜测迁移）。
- `preview` 在每次保存时由 Univer 的 `getDisplayValues()` 生成，最多 100 行 × 30 列，并记录 `truncated`。文档预览、PDF 和引用块回退只使用这个静态矩阵，**不加载 Univer**。
- `saveSheet` 用 IndexedDB readwrite transaction 读取当前记录并比对 `expectedRevision`，不匹配抛 `SheetRevisionConflictError`。成功后才更新内存 store 并广播 `{type:'sheet.updated', id, revision}`；删除广播 `sheet.deleted`。
- 任何同标签页或跨标签页的显式保存都会递增 `revision`。当前页看到 revision 跳到自己的预期之外时显示 reload 横幅。
- 保存防抖：Univer 命令后静置约 250ms 生成一次快照，编辑页再约 450ms 后写 IndexedDB；`pagehide`、`visibilitychange: hidden` 和页面卸载时会 flush。

## 代码实现

| 文件 | 作用 |
|---|---|
| `web/src/utils/gfmTables.ts` | remark 解析定位 GFM 表、原始单元格拆分、单元格转义、单表定点替换（`findGfmTables` / `replaceGfmTable` / `buildGfmTable`） |
| `web/src/utils/gfmTableWorkbook.ts` | 把 GFM 表构建成临时 Univer 快照（字符串单元格 + 列对齐样式），清理末尾空行/列 |
| `web/src/utils/sheetBlocks.ts` | `sheet` fenced block 的解析、偏移量、引用、回退表与刷新；`createSheetBlock` 生成引用块 |
| `web/src/utils/sheetModel.ts` | `SheetDocument`/`SheetPreview` 类型、ID、空快照、校验、按 range 切片 |
| `web/src/services/sheetRepository.ts` | IndexedDB 读写；`putStoredSheetIfRevision` 原子比较-写入；冲突错误 |
| `web/src/stores/sheetStore.ts` | Zustand 的 SheetDoc store、初始化、保存/重命名/删除、BroadcastChannel 同步 |
| `web/src/components/SheetCanvas.tsx` | 懒加载 Univer 封装：创建/销毁、locale 包、命令事件、快照与预览读取；过滤初始化命令的重复快照 |
| `web/src/components/GfmTableEditorModal.tsx` | GFM 表格编辑弹层，保存时读回值和列对齐并调用父级写回 |
| `web/src/components/SheetEmbed.tsx` | 预览/PDF 的静态工作表卡片和回退表渲染，不 import Univer |
| `web/src/components/SheetPickerModal.tsx` | 编辑器的插入选择器；可新建空白表 |
| `web/src/components/LazyLoadBoundary.tsx` | 捕获按需加载 chunk 失败（首次离线打开未缓存的 sheet）并显示可理解提示 |
| `web/src/pages/SheetsPage.tsx` | `/sheets` 列表、新建、复制引用、删除 |
| `web/src/pages/SheetEditorPage.tsx` | `/sheets/:id` 编辑页：标题、自动保存、revision 冲突、reload、删除引用提示 |
| `web/src/components/MarkdownDocument.tsx` | 新的表格「用表格编辑」入口、`remarkSheetBlocks`、静态 sheet 渲染、PDF 模式不显示交互 |
| `web/src/components/Editor.tsx` | 插入工作表按钮/选择器、GFM 弹层和保存后的 CodeMirror 事务（预览→编辑切换时 `pendingDocumentChangeRef` 保持撤销） |
| `web/src/App.tsx` | `/sheets` 与 `/sheets/:sheetId` 懒加载路由；应用启动时初始化 sheet store |
| `web/src/utils/exportDocuments.ts` | 导出全部时加入被引用的 `sheets/<id>.json`、manifest.sheets，并刷新回退表 |
| `web/scripts/generate-offline.mjs` | 按 Vite manifest 排除 Univer/SheetCanvas 等 sheet-only 资源，改为首次打开时运行时缓存 |
| `web/scripts/sheet-integration-check.mjs` | 18 断言的端到端回归脚本 |

### Univer 接入细节

- 依赖：`@univerjs/presets@1.6.3`、`@univerjs/preset-sheets-core@1.6.3`、`rxjs@7.8.2`、`unified@10.1.2`、`remark-parse@10.0.2`；为兼容 TypeScript 4.9 固定了 `@types/node@18.19.0`（Univer 依赖拉入了不兼容的 26.x）。
- 只有 `SheetCanvas.tsx` 导入 Univer 运行时和 CSS；它只被懒加载的 `GfmTableEditorModal`、`SheetEditorPage` 引用。首屏入口静态依赖闭包不含任何 Univer chunk（Vite manifest 验证）。
- locale：按站点语言动态加载对应的 Univer locale pack（en/zh/zh-TW/ja/es/fr/pt/de/it/pl/ru/ko/ar/id/vi），其他语言回退英文。`web/src/types/univer-locales.d.ts` 补了 locales 子路径的模块声明（TS 4.9 的 node 解析不读 package exports）。
- React 18 的 StrictMode 按官方做法在 `useEffect` 中创建子容器，卸载时 `queueMicrotask(() => univer.dispose())`；重挂载使用新容器。
- 监听 `fWorkbook.onCommandExecuted` 后用 250ms 静置合并，比较 `workbook.save()` 的 JSON；相同则忽略（Univer 启动时的 `set-activate-cell-edit` 等命令不应触发保存）。
- 首次启动时自动触发的保存已用 revision 1 验证，不产生误报 stale 横幅。

## 验证

执行环境：本地 `vite preview`（生产构建），headless Chrome。测试结果只依赖本地浏览器与 IndexedDB，不需要后端。

### 单元测试

```bash
cd web
./node_modules/.bin/esbuild src/utils/gfmTables.test.ts --bundle --platform=node --format=esm --outfile=/tmp/gfmTables.test.mjs && node /tmp/gfmTables.test.mjs
./node_modules/.bin/esbuild src/utils/sheetBlocks.test.ts --bundle --platform=node --format=esm --outfile=/tmp/sheetBlocks.test.mjs && node /tmp/sheetBlocks.test.mjs
./node_modules/.bin/esbuild src/utils/sheetModel.test.ts --bundle --platform=node --format=esm --outfile=/tmp/sheetModel.test.mjs && node /tmp/sheetModel.test.mjs
./node_modules/.bin/esbuild src/utils/exportDocuments.test.ts --bundle --platform=node --format=esm --outfile=/tmp/exportDocuments.test.mjs && node /tmp/exportDocuments.test.mjs
node --experimental-strip-types src/i18n/locales.test.ts
```

覆盖：GFM 表的 remark 位置、转义/行内代码/粗体/链接、对齐读写、原样保存不变、单表替换、范围外文本不动、区块解析与偏移量、引用计数、回退刷新、SheetDoc 校验与切片、导出 ZIP 的引用 sheet 打包、28 locale 的 313 个键与占位符一致。

### 端到端

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4173 --strictPort --host 127.0.0.1
# 另一个终端
node scripts/sheet-integration-check.mjs http://127.0.0.1:4173
```

`sheet-integration-check.mjs` 本次 18 个断言全部通过：

1. `/sheets` 空状态、新建、Univer canvas 加载、初始不误报冲突/已保存状态。
2. 独立页输入 `hello`、`2`、`=B1*2` 后自动保存；IndexedDB 中 `preview.rows` 为 `[['hello','2','4']]`，公式有结果。
3. 编辑器用「插入工作表」生成引用块并通过预览显示 hello/2/4 和「打开编辑」；Markdown 带 GFM 回退表；刷新后仍可显示。
4. 新标签页编辑同一 SheetDoc（把 B1 改成 9），另一标签页的预览收到 BroadcastChannel 更新并重算为 18。
5. 独立的 GFM 表用弹层改 B2 为 NEW：保存写回值、保留对齐行、未改行不动；一次撤销恢复原表。
6. 全程 0 条 console error / 未处理异常。

另外手工验证（同一构建）：在带 embedded sheet 的预览中点击「下载 PDF」，`pdftotext` 可提取出 hello、2、4，说明 PDF 走的是静态 SheetEmbed 路径。

另用 CDP `Network.setBlockedURLs` 阻止 `SheetEditorPage` chunk 请求，模拟「从未缓存就离线打开」：页面显示「无法加载工作表编辑器…」并提供「全部工作表」返回链接，没有白屏或未捕获异常。

### 线上验证

- 发布：`/work/markdowntopdf.cn/releases/20261222T093533Z`，`REVISION` 为 commit `592f494822d593e1d16ec7b16b5930037ff39fdd`。
- 发布后 `/health` 返回 200，`markdowntopdf.service` active、`NRestarts=0`，`current/REVISION` 与本地 HEAD 一致。
- 同一套 `sheet-integration-check.mjs` 在 `https://markdowntopdf.cn` 上 **18 断言全部通过**（测试的新标签页也注入了 DNT；测试前后 `/api/stats/summary` 的 views/visitors/pdf_exports/new_documents 均为 107/57/6/105，没有新增统计事件）。
- 线上 `offline-manifest.json` 为 390 URL / 21.0 MB（SW cache version `f5b5a0f1b08f`）；检查线上 `sw.js` 不包含 `SheetCanvas` 或 `@univerjs` 预缓存条目。

### 回归

- `npx tsc --noEmit` 通过。
- `npm run build` 通过。
- 既有 `scripts/offline-check.mjs`：21 个断言通过（首屏离线、PDF、路由、无 console error）。
- 既有 `scripts/responsive-layout-check.mjs`：通过（320–1440px、28 语言、RTL、触控尺寸、0 console error）。
- `scripts/editor-experience-check.mjs`：通过（编辑、撤销、预览切换、工具栏等）。
- 构建输出：`SheetCanvas-*.js` 6,135.00 kB（gzip 1,525.58 kB）、`SheetCanvas-*.css` 128.68 kB（gzip 18.81 kB）；首屏入口静态闭包不含 Univer。

### 离线边界

- 现有 Service Worker 安装时预缓存 390 URL / 21.0 MB；`generate-offline.mjs` 读取 Vite manifest，排除了所有 `node_modules/@univerjs/*`、SheetCanvas（含 CSS）、GfmTableEditorModal 和 SheetEditorPage chunk。
- SheetCanvas 等文件首次在线打开表格时由 Service Worker 的运行时缓存（Cache First）写入。之后再离线打开 `/sheets/:id` 和 GFM 编辑器可用。
- 首次访问就离线、从未打开过任何 sheet 时，`/sheets` 列表本身仍可见（小页面在预缓存里），但进入 `/sheets/:id` 会触发 chunk load 失败；`LazyLoadBoundary` 显示「无法加载工作表编辑器…」并给「全部工作表」返回链接，不让整个页面白屏。此路径没有单独写进 `sheet-integration-check.mjs`。
- 如果不想让 SheetCanvas 进入任何缓存，当前方案不满足：它仍会在首次在线打开后进入 SW runtime cache。

## 已知边界

- 不包含多人实时协同；`revision` 冲突只解决同浏览器标签页的并发写入。两台设备之间没有同步。
- 不包含 `.xlsx` 导入/导出；只编辑本地 SheetDoc。
- GFM 编辑器只回写值和列对齐。样式（颜色、粗体等）、合并、公式定义不会写回 Markdown；公式写回显示值前会确认。没有专门的列对齐按钮（值从分隔行读入并保留）；要改对齐可编辑 Markdown 源。
- 嵌入 block 里的回退表是插入时的快照；独立页之后改的数据，预览因为读 store 会立即更新，导出全部时会刷新回退表，但原文档里的 fallback 文本不会自动重写。
- Univer 的 core preset 之外的高级插件（筛选、条件格式、数据校验、查找替换、图表、透视表等）没有开启；它们可能属于开源附加包或 Univer 商业版。
- 移动端没有专门做 Univer 触屏体验验收；GFM 弹层是全屏，页面会保留横向滚动。依赖桌面键盘/鼠标的坐标操作仅用于自动化测试。
- 删除被引用工作表目前是直接删除（带提示）。Markdown 引用块会保留回退表；没有做软删除/回收站。
- 本地数据存在 IndexedDB，清除站点数据会丢失；无云端备份/跨设备。
- 新增的 50 个 `sheets.*` 键已补齐 28 个 locale 并通过占位符一致性测试；目前只有 `en`、`zh`、`zh-TW` 提供译文，其余语言暂时显示英文文案。Univer 自身 UI 使用随站点语言动态加载的官方 locale 包（支持的语言见上）。
