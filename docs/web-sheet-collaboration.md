# 前端 Web Sheet 与协同：方案

日期：2026-12-22  
状态：范围已确认并实现；本文保留方案推演，实际实现与验证见 [web-sheet.md](./web-sheet.md)。

> **确认结果（2026-12-22）**：只做第 0 节的 A（编辑器与独立页共用表格数据）；GFM 表格只写回值和列对齐；不做多人实时协同（第 10 节留作后续备选）；不做 `.xlsx` 导入/导出。实际实现的入口、存储、验证与已知边界以 `web-sheet.md` 为准。

## 0. 结论

1. **表格 UI 推荐用 Univer 开源版（Sheets core，Apache-2.0）**，动态加载，不用 ExcelJS 当编辑器。ExcelJS / SheetJS 只是 `.xlsx` 读写库，不是 web sheet UI。
2. **第一期（P1）做「同一份表格数据，两个入口」**：
   - 编辑器内的 GFM 表格可以打开成 sheet 编辑，保存后写回原 Markdown 表格；
   - 可以创建真正的工作表（公式、样式、多个 sheet），在独立页 `/sheets/:id` 使用，也可以插入到 Markdown 里；
   - 两者共用同一套 `SheetDoc` 数据，本机多标签页通过 BroadcastChannel 同步。**这一期全部在本地，不上传。**
3. **第二期（P2）才是「多人实时协同」**。它需要登录、云端存储、WebSocket、权限和冲突处理，建议单独排期。Univer 的官方实时协同是**商业功能**（Business 起价 $99/月，25 个协同连接；开源核心不含协同服务和 xlsx 导入导出）。如果预算不接受，需要评估自研 Yjs 适配或先做「分享查看 / 单人编辑」，不能假设「接一个 WebSocket 就完成协同」。
4. 已用临时工程验证：Univer 1.6.3 + React 18 + TypeScript 4.9 + Vite 4 能构建通过；但最小 sheet chunk 已有 **6.7 MB（gzip 1.69 MB）**，必须按需加载，并调整现有 Service Worker 的全量预缓存策略。

这里的「协同」有两种可能，建议先确认是哪一种：

| 解释 | 内容 | 本文位置 |
|---|---|---|
| A. 入口与数据的协同 | 编辑器里的表格、独立工作表共用同一个 sheet 内核和数据，改了这边那边能看到 | 第 1–9 节，**建议现在做** |
| B. 多人实时协同 | 多个用户同时编辑同一张表，看到彼此的光标/选区，分享权限 | 第 10 节，**单独决定** |

---

## 1. 现有代码的约束

| 现状 | 对方案的影响 |
|---|---|
| 编辑器是 CodeMirror 6，Markdown 文本是唯一正文；预览是 `react-markdown` + `remark-gfm`，PDF 用同一个 `MarkdownDocument` | 编辑器内的 GFM 表格要保留 Markdown 可写回；PDF 不能依赖 Univer 运行时 |
| 本地文档存在 `localStorage` 的 `mdp_workspace_v1`，自动保存，无云端同步 | 表数据不能塞进 localStorage：配额本来就被画图 data URL 占用；应使用 IndexedDB |
| 后端 FastAPI + SQLAlchemy + SQLite，Uvicorn 单 worker；Nginx 只代理 `/api`；目前没有 WebSocket | P1 不需要后端；P2 需要新增 WS 代理、数据表和连接管理 |
| 离线是既有承诺：Service Worker 会把构建产物里的全部 JS 预缓存 | Univer chunk 不能跟着首屏离线包全量预下载（会多 ~1.7 MB gzip/约 6.7 MB 原始）；要改为打开表格时再缓存 |
| 已有 `React.lazy` 的 Excalidraw 画图、Markdown 预览、思维导图等按需加载先例 | sheet 也走独立 chunk；不要让编辑器首屏 import Univer |
| 28 个 locale 有一致性测试，响应式有布局回归脚本 | 新增文案要补齐；小屏的 sheet 编辑要单独验证 |
| `react-markdown@8` 的组件会拿到 HAST `node.position`（已查看当前依赖实现） | 可以从预览里的表格拿到它在 Markdown 中的源范围，做定点替换 |
| 既有「web-lmstudio 文本协同」只是同源 BroadcastChannel 的显式快照，不是 CRDT | 可作为本机多标签页通知的参考，不能把它当作多人实时协同的基础 |

关键原则：**Markdown 永远保持可读、可导出；sheet 只是它的结构化编辑方式。** 不能为了完整 Excel 功能，让正文变成一坨无法阅读、无法被普通 Markdown 工具处理的 JSON。

---

## 2. 候选库比较

npm 版本与维护时间查询于 2026-12-22。

| 候选 | 许可 / 维护 | 判断 |
|---|---|---|
| **Univer `@univerjs/presets` / `preset-sheets-core` 1.6.3** | 核心 Apache-2.0；npm 2026-12-16 更新 | **采用**。React 18/19 支持，公式引擎、多工作表、格式、合并、冻结、数字格式等在开源 core preset；插件式，有官方 React 集成文档。体积大，高级协同/图表/透视表/xlsx 导入导出属商业版 |
| FortuneSheet `@fortune-sheet/react` 1.0.4 | MIT；npm 2025-11 更新 | 备选。React 原生、源码来自 Luckysheet，`onOp` 操作流可接后端；功能与维护活跃度弱于 Univer，公式/操作协议要自担。只有 Univer 体积或授权不满足时再评估 |
| Luckysheet 2.1.13 | MIT；最后一次发布 2022-05 | 不采用。npm 页面已声明不再维护 |
| Handsontable 19.0.0 | 商业许可 | 不采用。它是 data grid，公式要另配 HyperFormula；不是完整 spreadsheet，许可也不合适 |
| ExcelJS 4.4.0 / SheetJS CE 0.18.5 | 文件读写库 | 不是 UI。可补 `.xlsx` 导入导出，不能回答「编辑器内表格用什么编辑」 |
| HyperFormula 4.0.0 | GPLv3 / 商业双许可 | 不在默认方案中引入；Univer 自带开源公式引擎 |

Univer 相关官方资料：

- [安装与基本用法](https://docs.univer.ai/guides/sheets/getting-started/installation)（文档版本 1.6.3）
- [React 集成与 StrictMode 清理](https://docs.univer.ai/guides/sheets/getting-started/integrations/react)
- [Sheets 核心功能](https://docs.univer.ai/guides/sheets/features/core)
- [Collaboration 文档](https://docs.univer.ai/guides/sheets/features/collaboration)
- [Pricing](https://univer.ai/pricing/)：开源核心 Apache-2.0；实时协同、Server SDK、Office 文件转换、图表/透视表等属商业版。Business 起价 $99/月（$1,000/年，25+ 编辑连接，5,000+ 导出/月），开发试用 Freemium 最多 3 个协同连接。

### 2.1 已做的可行性验证

在 `/tmp` 的一次性工程（不改仓库）里装了 `@univerjs/presets@1.6.3`、`@univerjs/preset-sheets-core@1.6.3`：

- React 18.2.0 + TypeScript 4.9.5 + Vite 4.5.14，`createUniver` + `UniverSheetsCorePreset` 能通过 `tsc --noEmit` 和 `vite build`。
- 只为 locale 子路径补了一个模块声明（包内没有对应 d.ts）；Univer 自身类型没有卡住 TS 4.9。
- Vite 生产构建：sheet 主 chunk **6,725.44 kB / gzip 1,691.68 kB**；CSS 128,203 bytes；`dist` 约 11 MB（其余主要是 Univer 自带的多语言 chunk）。
- 这是最小空白工程、只含基础 preset 的结果；没有接真实主站，也没有测真实编辑性能。正式实施前还要在仓库里做一次带 `React.lazy` 的接入验证。

**结论：可行，但体积门槛明确。** Univer 必须是一个独立的懒加载块，首屏不能 import；也不能进入当前 Service Worker 的预缓存清单。

---

## 3. 第一期要做成什么

```
Markdown 文档（localStorage）
  ├─ GFM 表格 ──「用表格编辑」──▶ 轻量 sheet 弹层 ──保存──▶ 写回同一段 GFM 表格
  │                         └─「另存为工作表」──▶ 独立 SheetDoc
  └─ 嵌入工作表块（只存引用）+ 自动生成的 GFM 回退表 ──▶ 打开完整 Univer 编辑器
                                                        │
                              ┌─────────────────────────┴─────────────────────┐
                              ▼                                               ▼
                 /sheets/:id 独立编辑页                           编辑器内全屏弹层
                              └──────────── 同一份 SheetDoc（IndexedDB） ──────┘
```

两类表格，语义不同：

| | 编辑器内的 GFM 表格 | 「嵌入工作表」 |
|---|---|---|
| 数据源 | Markdown 里的 pipe table 本身 | 独立 `SheetDoc`，Markdown 只存引用 |
| 能保存什么 | 值、列对齐；保留未改单元格的原始 Markdown 文本 | 公式、样式、合并、列宽、多 sheet 等 Univer 完整能力 |
| 在哪儿编辑 | 预览中的「用表格编辑」→ sheet 弹层 | 弹层 / 独立 `/sheets/:id` 页 |
| 预览 / PDF | 现有 GFM 渲染 | 自动生成的回退 GFM 表（不加载 Univer） |
| 普通 Markdown 工具 | 完全可读 | 读出引用块和回退表；引用可能失效 |

**现有的 GFM 表格不自动升级成 SheetDoc。** 只有用户明确点「另存为工作表」时才转换，避免悄悄改变既有文档结构和导出结果。

---

## 4. 编辑器内的 GFM 表格

### 4.1 入口

- 预览里每个表格右侧/上方放一个只在 `mode === 'preview'` 出现的「用表格编辑」按钮；PDF 模式不渲染该按钮。参考现有的 `onEditDrawing` 回调模式，由 `Editor` 传给 `MarkdownDocument`。
- 打开一个全屏或大尺寸弹层，里面是 Univer 的单表编辑模式（隐藏 sheet tab 等与 GFM 不相容的入口，仍是同一个组件）。
- 可加一个 CodeMirror 命令：光标在 GFM 表格内时，从视图栏进入编辑（作为键盘/可发现性补充，MVP 可后置）。

### 4.2 打开与写回

1. 用 `react-markdown` 组件拿到的 `node.position`（或 remark AST 的 offset）确定**只属于这张表**的 Markdown 范围，不能整篇重新生成。
2. 把表格解析成二维字符串矩阵，保留单元格的原始 Markdown 文本（例如 `**粗体**`、`` `code` ``、链接仍是文本）。不把它当富文本转义成纯文本。填入一个临时 Univer workbook；列对齐映射为列对齐。
3. 用户编辑的仍是一个个的原始单元格文本：想用 Markdown 行内语法就直接打 Markdown。UI 给提示；不承诺把 `**x**` 显示成真正的粗体。
4. 保存时：
   - 对照原始矩阵，**只重写发生变化的单元格**；未改动的单元格、列宽标记、分隔行保持原样，减少无意义的 diff。
   - 对改动后的单元格转义：内容里的 `|` 改为 `\|`，换行写成 `<br>`（或拒绝并提示），反斜杠按 GFM 规则处理；保留/修改列对齐标记。
   - 用 CodeMirror transaction 写回该范围，保留撤销；如果从预览进入（编辑器视图当时已卸载），保存时切回编辑视图并在挂载后 dispatch，确保 Ctrl+Z 能撤销这次修改。
5. GFM 不支持合并、跨列、公式显示态、颜色等。用户如果使用了这些，不应悄悄丢掉：
   - 弹层中禁掉或明确警示这些操作；
   - 保存时检测 workbook 与 GFM 能表达的子集不一致，提供两个选择：「仅保存值和列对齐到 Markdown」或「另存为工作表，并把原位置替换成引用块」。
6. 每次保存后校验生成的表格能被 `remark-gfm` 解析回相同矩阵；特殊字符做单元测试和真实 E2E。

回归必须覆盖：原样保存不产生任何 diff；只改一个单元格只动那一行；含 `|`、反斜杠、`<br>`、链接、行内代码、粗体、对齐标记的表格；含多个表格时只改目标表格；撤销一次回到原表。

---

## 5. 嵌入工作表块

### 5.1 Markdown 语法

用自定义 fenced code block，UI 生成、用户不用手写；CommonMark 兼容，普通渲染器至少不会当 HTML 执行。

````md
```sheet id="sht_7f3c9a" range="A1:F20"
| 科目 | 金额 |
| --- | ---: |
| 收入 | 100 |
| 成本 | 60 |
```
````

- info string 里只有 `id`（必填）、`range`（可选，默认已用区域）等少量稳定元数据；标题、创建时间、版本在 SheetDoc 里，不在 Markdown 里重复维护。
- fenced block 的内容是**自动生成的回退快照**：把当前计算结果值按 GFM 表格写进去（必要时截断到比如前 200 行/50 列，并标注截断）。它不是数据源；有对应 SheetDoc 时渲染器只展示 sheet，并在下一次保存时重写它。
- 不写内联 JSON / base64；不新增危险 HTML。用 remark 插件识别 `lang === 'sheet'` 的代码块，在预览 AST 中替换为 sheet 卡片；在 PDF 路径中把它当普通 GFM 表渲染，从而继续生成可选中文字的 PDF。
- 找不到对应 SheetDoc（被删、只导出了 md、其他设备打开）时，显示回退表和「工作表不存在/仅剩快照」，不丢内容。
- 引用只按 id 关联，不存图片路径或位置；重命名、移动文档不会断。

### 5.2 插入流程

- 编辑器视图栏加入口「插入工作表」/「工作表」：列出本机 SheetDoc，也可以「新建空白工作表」。
- 选定后取得当前选区或已用区域（稳定行/列地址），在光标处插入上面的引用块；焦点回到编辑器并保留撤销。
- 独立页上可以「复制引用块」或「打开编辑器」；如果实现「插入到某篇文档」，需要文档选择器，MVP 不必须。
- 独立页修改 SheetDoc 后，编辑器里的块要能看到更新：更新的是回退表与预览数据；页面若正在显示，应监听 store 的 revision 并刷新。修改必须由用户在表编辑器中保存/自动保存触发，不自动改 Markdown 正文。

### 5.3 引用与删除

删除 Markdown 里的块不会删除 SheetDoc（可能还有其他文档引用）。独立页删除前扫描本地文档里的 `id` 并提示「仍被 N 篇文档引用」；被引用时默认只删首页列表/软删除，不硬删。`export-all` 的 ZIP 里增加被引用的 `sheets/<id>.json` 与清单；单篇 `.md` 复制走人时只剩回退表，这是可接受的降级，UI 要告知。

---

## 6. 独立工作表

- 路由：`/sheets`（列表：新建、最近更新、搜索）和 `/sheets/:sheetId`（全屏编辑器）；沿用现有 SPA 的懒加载路由。入口放在编辑器顶部/侧栏。
- 两个入口共用 `SheetCanvas` 封装和 `SheetDoc` store，不用 iframe。页面标题、保存状态、重命名、复制、删除、在新标签页打开在页面上完成。
- 新建空白或「从表格新建」。独立页可以有多个 sheet、公式、数字格式、合并、冻结、列宽等开源 core 已带的功能。高级插件（筛选、条件格式、数据校验、查找替换等）另装对应开源包，不在 MVP 一起放开。
- 自动保存（防抖 + 关闭/隐藏时 flush），有保存中/已保存/失败提示；保存失败不丢内存编辑（类似现有本地文档）。
- 不把「独立使用」绑定登录。未登录用户先本地用 IndexedDB；以后 P2 的云端表用显式「保存到云端/分享」迁上去。

### 6.1 数据模型与存储

```ts
interface SheetDoc {
  id: string              // 'sht_' + UUID，写进 Markdown 的引用
  title: string
  schemaVersion: 1
  revision: number        // 每次成功保存 +1，用于本机多标签页冲突检测
  snapshot: IWorkbookData // Univer 原生 workbook 快照：sheet、cellData、styles、mergeData 等
  createdAt: number
  updatedAt: number
}
```

- 快照放 **IndexedDB**（例如 `mdp_sheets_v1` / `sheets`），不占 `localStorage` 的 5 MB 配额；列表明细可以只缓存轻量索引。`snapshot` 是序列化 JSON，读写时做形状校验和 `schemaVersion` 检查，未知版本拒绝覆盖。
- `revision` 是本地乐观锁：打开时记住 base revision，保存前重读；不一致就显示「其他标签页已更新」的重新载入/另存选择，不能静默覆盖。
- 同源其他标签页用 `BroadcastChannel('mdp-sheets')` 发 `{type:'sheet.updated', id, revision}`，收到后刷新列表/预览；这与现有 web-lmstudio 的通道是不同 topic，互不干扰。
- 独立页和编辑器弹层不要同时持有可写实例；若检测到同一 id 已在其他标签页编辑，用 revision 冲突流程兜底。
- 不修改现有 `mdp_workspace_v1` 结构。如果未来要进 ZIP/导入，遇到未知 `schemaVersion` 的文件整表拒绝并提示，不尝试猜测。

---

## 7. 预览、PDF、导出与离线

- **预览**：有 SheetDoc 时显示工作表卡片/缩略表 + 「打开编辑」；不加载 Univer 就能显示（用回退 GFM 或轻量静态渲染）。
- **PDF**：继续使用现有的 `MarkdownDocument` 文本 PDF 管线，把嵌入块的自动回退 GFM 表当作普通 GFM 表排版。**导出路径不加载 Univer。** 跨页重复表头等现有表格能力继续生效；列很宽时沿用现有表格的横向策略。
- **导出全部**：ZIP 增加所引用 SheetDoc 的 JSON 与 manifest 条目；保持每篇 md 独立可读。复制单独一篇 Markdown 会丢 SheetDoc 的公式/格式，只剩回退表，需要在 UI 标注。
- **离线**：SheetDoc 在 IndexedDB，离线照样可改（只要 Univer chunk 已加载过）。但当前 Service Worker 预缓存所有 JS，会让每个首访者都后台下载 1.7 MB gzip 的 Univer；必须改 `generate-offline.mjs` 排除 sheet chunk，让运行时缓存只在用户真正打开表格后发生。于是「首次在线访问后全部功能离线可用」会出现一个明确例外：**没有在线打开过工作表，就离线打不开 sheet**（可显示说明并继续用 GFM 表）。离线清单与离线 E2E 脚本需要相应更新。
- **响应式**：Univer 的移动端 UI 插件仍标注为实验性；MVP 以桌面为主。小屏至少保证回退表可读、可打开全屏弹层；触屏编辑要单独实测，不能直接承诺和桌面一致。新入口要纳入现有响应式回归（视图栏本来在窄屏就横向滚动）。
- **a11y**：Univer 网格是自绘渲染，读屏支持需要实测；回退 GFM 表保证阅读/导出可访问，不要只靠 canvas。

---

## 8. 分期与工作量

单人粗估，不含设计反复、翻译工作和多人协同：

| 阶段 | 范围 | 粗估 |
|---|---|---|
| P0 | 在仓库里接 `SheetCanvas`，确认 Vite 拆包、TS 4.9、CSS、`univer.dispose()`（参考官方 React 的 microtask 清理）与离线排除 | 0.5–1 天（已在 /tmp 做过空白验证） |
| P1a | `/sheets` 列表 + `/sheets/:id`、IndexedDB SheetDoc、自动保存、revision 冲突、广播通道 | 2–3 天 |
| P1b | 预览里 GFM 表格「用表格编辑」、AST 位置、写回、撤销、转义 | 2–3 天 |
| P1c | `sheet` 引用块、回退表、插入/打开、预览/PDF/ZIP/删除引用提示 | 2–4 天 |
| P1d | 单元测试、真实 E2E、离线与响应式回归、28 locale | 1–2 天 |
| 合计 | **P1** | **约 7–12 个开发日** |
| P2 | 多人实时协同，见下一节 | 另估，先做决定和 PoC |

P1 的验收标准：

1. 原样打开再保存 GFM 表，正文无任何 diff；只改一个单元格时只动该段。
2. 含 `|`、反斜杠、`<br>`、链接、行内代码、粗体、对齐标记的表格往返后仍能解析成同样的矩阵；撤销能还原。
3. 新建/编辑/刷新后 SheetDoc 还在，公式能算；独立页修改后，编辑器里的预览和回退表能更新。
4. 插入引用块后，预览能看到表；PDF 能提取到正确文字；ZIP 里带 SheetDoc。
5. 首屏入口 JS 不加载 Univer；Service Worker 首轮预缓存不包含 Univer chunk；未在线打开过表格时离线给出可理解提示，在线打开过后离线可继续。
6. 现有构建、类型检查、locale 一致性、响应式与离线测试通过，浏览器控制台无新错误。

如果希望更快出一个可看的小样：可以先只做 **P1b（GFM 表格编辑弹层）**，不碰独立页和引用块；它就能回答「用 web sheet 编辑编辑器内表格」这个最直接的问题。

---

## 9. 建议的落地顺序

1. 先确认「协同」是第 0 节 A 还是 B。如果只是 A：按 P1 做，先做 GFM 表格编辑弹层。
2. 做 P0/P1 时，把 `SheetCanvas`、`SheetDoc`、引用块格式当成稳定边界，所有 Univer import 都收在懒加载 chunk 里；以后换库或加协同不需要动正文。
3. 等出现真实的多人同时编辑需求，再进入下面的 P2。不要在第一期预埋 WebSocket 或半套 CRDT。

---

## 10. 多人实时协同（P2，单独立项）

### 10.1 首先排除的做法

「每人改完把整份 workbook JSON 上传，服务器以最后到达的为准」会静默丢掉并发修改；「用 BroadcastChannel 广播」只能同浏览器，不是多人。要真正同时编辑，必须有 OT、CRDT 或服务端串行化的操作合并。结构操作（插行/删列/合并）会把其他单元格地址整体移动，比改一个格难得多。

### 10.2 选择 A：Univer 官方协同服务

- 用 `@univerjs/preset-sheets-collaboration` 及 `@univerjs-pro/collaboration*` 客户端包 + Univer Server SDK，官方文档列明了服务端和浏览器集成，使用 OT。
- 优点：并发结构操作、undo、选区、公式重算等语义由官方处理，风险最低、接入最快。
- 代价：**商业授权**（2026-12-22 查价：Business 从 $99/月起或 $1,000/年，含 25+ 编辑连接、5,000+ 导出/月；开发测试 Freemium 只有 3 个协同连接）；需要新增一个 Node 协同服务进程、它的存储/权限接入、Nginx 代理与运维。授权按编辑连接数量计，未协同的使用不计。
- 适合：确定把协同当作付费或核心功能，且近期就要上线。

### 10.3 选择 B：自建协同

用 Yjs（MIT）做 CRDT，FastAPI 增加 WebSocket 通道，把更新持久化到 SQLite，新客户端先拿快照再接增量；IndexedDB 做本地离线队列，重连后合并。大致数据：

- `sheet_documents(id, owner_id, title, snapshot_json, schema_version, revision, updated_at)`
- `sheet_acl(sheet_id, user_id, role)`；分享链接用不可猜测 token，支持只读/可编辑，沿用现有登录鉴权。
- `sheet_updates(sheet_id, seq, update_blob, client_id, created_at)`，定期合并为检查点；单 Uvicorn worker 内做连接 hub，将来多实例需要 Redis/共享存储。

**难点不在 WebSocket，而在 Univer ↔ Yjs 的适配**：要把 Univer 的命令/变更翻译成稳定的操作（行/列要有稳定 id，不能只用会变化的行列号），远端更新要能安全应用并触发公式重算，还要处理 undo/redo、选区 awareness 和 schema 版本。官方开源核心没有协同协议，不能只装 `y-websocket` 就当完成。合理的第一步是 PoC，只覆盖单元格值/样式，实时状态下先禁用行/列结构操作；验证通过后再放开，别一开始就承诺 Excel 全量并发语义。

### 10.4 更便宜的第一步

如果只是「把表发给别人看」或偶尔两人改，可以先做**分享链接（只读）+ 复制副本**，或「同一时间只允许一个编辑者，其他只读」的租约锁。这比实时协同简单许多，也避免假协同带来的丢数据。等真的需要「同时改」再上 A 或 B。

### 10.5 我的建议

- 现在先把 P1 的本地 SheetDoc 和编辑器嵌入做好，数据结构留好 id/revision。
- 有预算且近期需要完整协同：先做官方协同的试用 PoC（开发期 3 连接），确认授权、部署和账号接入后再排期；这是推荐的低风险路径。
- 没有预算但必须实时：先做 Yjs 适配 PoC（限单元格操作），不要直接排全量里程碑。
- 还需要你确认：谁可以编辑？分享链接是否必须登录？是否需要评论/版本历史？这些会决定权限模型和是否需要官方协同。

---

## 11. 待确认的问题

1. 你说的「协同」是 A（编辑器 + 独立页共用表格数据）还是 B（多人实时编辑）？还是两者都要？
2. GFM 表格编辑只保存「值 + 列对齐」、公式和样式只能走独立工作表——这个边界能接受吗？还是要求 Markdown 里也保留公式/样式（那需要把嵌入块的数据模型做得更重）？
3. 是否需要 `.xlsx` 导入导出？如果只是要「像 Excel 的 web sheet」就不必须；要的话建议单列一步，优先评估 SheetJS CE / ExcelJS，不用 Univer 的收费 exchange。
4. 若做多人实时：能接受 Univer Business 授权（$99/月起）和新增 Node 协同服务吗？还是希望全自研/先只读分享？
5. 独立工作表主要面向本机离线使用，还是要登录后跨设备？这决定 P2 的云端存储是否要马上做。
