# 页面适配：窄视口下编辑器头部抖动修复

日期：2026-12-22

## 现象与原因

右侧打开 Chrome DevTools 后视口变窄，输入时编辑器顶部 header 高度会跳动，进而把下面的编辑器整体上下推拉。

复现（1440×1000 的 headless Chrome，中文）：

| 视口宽 | 修复前 header 高度 | 说明 |
|---|---|---|
| 1100px | 82px ↔ 106px | 「正在保存…」与「已保存到本地 HH:MM」两种文案宽度不同，左侧状态行在单行/两行间切换 |
| 960px | 126px ↔ 142px | 同上，同时 action 区挤压标题区 |
| 900px | 158px | 标题、状态与按钮措辞被挤成多行（截图见下） |
| 800px | 158px，且 header 内容 602px > 544px | 出现横向溢出 |

根因：顶部行是 `flex-nowrap`，右侧按钮组固定不收缩，左侧标题/状态区被压窄；`saveStatus` 从 saving 切换为 saved 时文案变长，原本单行的状态行换行，header 高度随之变化。输入每 400ms 的自动保存都会让该切换发生，所以看起来是输入时抖动。

## 修复

- 顶部行改为 `flex-wrap`；左侧标题区 `flex-1 basis-[16rem] min-w-0`，右侧操作区可换到下一行并 `justify-end`。
- 小于 `xl`（1280px）时隐藏按钮文字（上传/水印/下载 PDF/登录）与语言名，只保留图标和语言 flag；按钮保留 `aria-label`、`title` 和原文字 DOM，可访问名称不丢。
- 小于 `xl` 时隐藏状态行里重复的静态品牌名，只显示保存状态，并给状态文本 `whitespace-nowrap` 防止单词换行。
- header 内边距在窄视口用 `p-3`，`xl` 恢复 `p-4`。
- 1440px 时呈现与原来一致：文字按钮全部显示。

## 自动化验证

脚本：`web/scripts/responsive-layout-check.mjs`

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4178 --strictPort --host 127.0.0.1
node scripts/responsive-layout-check.mjs http://127.0.0.1:4178
# 可选：CHROME_PATH / CDP_PORT（默认 9266）
```

37 个断言通过：

- 1440 / 1280 / 1100 / 1024 / 960 / 900 / 860 / 800 / 700px 逐级触发一次编辑，覆盖「initial → saving → saved」，每个宽度 header 高度唯一（不抖动），页面无横向溢出。
- 900px 下遍历全部 28 种语言：header 高度均为 70px 且保存状态切换时不跳动、无横向溢出。
- 900px 图标按钮缩略后仍有可访问名称（aria-label/textContent）；1440px 文字按钮恢复。
- 0 console error / 未处理异常。

修复后实测：

| 视口宽 | header 高度 | 编辑器高度 |
|---|---|---|
| 1440px | 82px | 840px |
| 1100–900px | 70px | 852px |
| 860–700px | 114px（两行稳定布局） | 808px |

同时回归：编辑体验、28 语言切换、离线检查全部通过。

线上验证：发布 `20261222T041622Z`（`REVISION 20ccbc8`）后，同套 37 断言在 `https://markdowntopdf.cn` 上运行通过；测试产生的 49 条 page_view 已清理。

## 边界（窄屏头部修复阶段）

本次覆盖 DevTools 常见的 700–1440px 桌面视口；更窄的手机宽度仍由固定的 256px 侧栏占位，未做移动端侧栏重排。700px 以下未纳入本测试目标。手机/平板的适配见下一节。

## 移动端适配（<1024px，2026-12-22）

目标：320–1023px 的手机与竖屏平板不再被固定的 256px 侧栏挤占，编辑、切换文档、上传、水印、导出等操作保持可用。

### 断点与布局

- `< lg`（<1024px）：侧栏默认收起为从行首滑出的抽屉，主区域占满视口；顶栏标题左侧出现菜单按钮（`#sidebar-toggle`，`aria-label`「本地文档」、`aria-controls="documents-sidebar"`、`aria-expanded`）。`lg` 及以上保持原来的 256px 静态侧栏。
- 抽屉：打开时显示半透明遮罩（点击关闭），焦点进入抽屉的关闭按钮，`Tab` 在抽屉内循环（`role="dialog"` + `aria-modal`）；点击关闭按钮 / 遮罩 / `Esc` 关闭，焦点回到菜单按钮。从抽屉新建、切换文档、点登录后自动收起；触屏下删除按钮不再依赖 hover，始终可见。RTL 语言下抽屉从右侧滑入（`start-0` + `rtl:translate-x-full`）。
- 遮罩与抽屉 `z-[60]`，高于全屏编辑（`z-50`）：全屏编辑时仍可打开文档抽屉。手动复制弹窗 `z-[70]`。
- 语言下拉在 `< sm` 改为视口内的 `fixed` 面板（`inset-x-2 top-16`），`sm` 及以上恢复右对齐 `absolute`；28 种语言均不超出视口。
- 视图切换栏与格式工具栏在 `< lg` 改为单行横向滑动（`overflow-x-auto` + `whitespace-nowrap` / `shrink-0`，隐藏滚动条），`lg` 及以上恢复换行。视图按钮在窄屏用更小的横向内边距（`px-2 py-1.5 lg:px-3 lg:py-1`），390px 下中文 5 个视图按钮刚好完整可见。
- `@media (pointer: coarse)`（触屏）下：顶栏按钮、语言按钮、菜单按钮与工具按钮最小高度 44px（`#sidebar-toggle` 同时最小宽度 44px）。
- 首页外壳 `.app-height` 使用 `100dvh`（`100vh` 回退）；`viewport` 增加 `interactive-widget=resizes-content`，软键盘弹出时布局随之收缩。
- 全局 `.modal-content` 限制 `max-height: calc(100dvh - 2rem)` 并允许纵向滚动，矮视口下登录/注册等弹窗不会被裁掉。

### 自动化验证

`web/scripts/responsive-layout-check.mjs` 由 37 条扩展到 141 条断言，继续使用 Chrome CDP：

- 320 / 360 / 375 / 390 / 414 / 430 / 640 / 768 / 1023px：触发一次编辑时 header 高度不变、无横向溢出、顶栏按钮有可访问名称；抽屉默认隐藏且菜单按钮可见、`aria-expanded=false`；视图标签不换行、视图栏高度 ≤44px；触屏（`pointer: coarse`）下所有顶栏/工具按钮 ≥44px 高；≥390px 时 5 个视图按钮无需横向滑动即可全部看到；编辑器可用高度 ≥220px。
- 390px 下遍历 28 种语言：无横向溢出、视图按钮不换行；阿拉伯语（RTL）下抽屉从右侧打开并在关闭后隐藏。
- 抽屉交互：打开/遮罩/关闭按钮/Esc 关闭、焦点进入抽屉并在关闭后回到菜单按钮、焦点陷阱、`role=dialog`/`aria-modal`、新建/切换文档后自动关闭并聚焦编辑器、触屏删除按钮可见；语言菜单保持在视口内并用 Esc 关闭。
- 390px 下 `/help`、`/terms`、`/privacy`、`/login`、`/register` 无横向溢出。
- 1024px 时恢复 256px 静态侧栏、菜单按钮隐藏，无横向溢出。
- 0 console error / 未处理异常。

本地执行（Vite dev 与 `npm run build` 产物均通过）：

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4178 --strictPort --host 127.0.0.1
node scripts/responsive-layout-check.mjs http://127.0.0.1:4178
```

线上验证：发布 `20261222T050203Z`（`REVISION a57590a`）后，同套 141 断言在 `https://markdowntopdf.cn` 通过；测试产生的 86 条统计事件已清理。

### 已知边界

- 移动端验证使用 Chrome 的设备模拟（`mobile: true`、`pointer: coarse`、390×844 等），未在真机 iOS Safari / Android Chrome 上做过软键盘、手势与性能测试。
- 横向滑动的工具栏与视图栏没有额外滚动提示；部分语言下最右侧按钮需滑动才能看到（原 390px 中文 5 个视图按钮刚好可见）。
- 320px 宽度下顶栏操作区仍会换成两行（header 174px，编辑器高度 532px / 800px 视口）。

### 后续变化：web-lmstudio 协同入口（2026-12-22）

- 编辑器视图栏新增第七个动作「用 web-lmstudio 协同」：390px 下视图栏恢复横向滑动（390px 时 `scrollWidth - clientWidth = 122`；640px 时 4px；680px 及以上无需滚动）。单行标签、44px 触控高度与页面本身无横向溢出仍保持不变。
- `web/scripts/responsive-layout-check.mjs` 的「390px 五个视图按钮无需滚动」断言改为「≥680px 无需滚动」；640px 及以下由 `overflow-x-auto` 承接（该栏本来就允许横向滑动，见上文）。其余 320–1023px、28 语言、RTL、抽屉与页面溢出断言全部通过。
- 编辑器既有 `editor-experience-check.mjs` 也通过（0 console error）。
