# PDF 导出慢：字体误触发与按需字体加载

日期：2026-12-22

## 现象

官网 `https://markdowntopdf.cn` 在全新浏览器 profile 中打开后立即点「下载 PDF」，默认示例要等约 78 秒；Service Worker 就绪后再点，仍要等约 67 秒。热导出则只要约 0.36 秒。

## 根因

1. **默认示例被误判为需要 15.27MB 的完整字库。** `PDF_FONT_COMMON_CHARSET` 只有 3,872 字，缺《通用规范汉字表》一级字表 3,500 字中的 119 字（如「浏」），也缺 ASCII `!`、`^`。`needsFullFontCoverage()` 命中其中的「浏」（以及代码/数学里的 `!`、`^`），于是加载：
   - `SourceHanSansSC-Regular.ttf` 4,689,040 B
   - `NotoSansSC-Bold.ttf` 10,585,504 B
2. **每次导出都加载全部 20 个 KaTeX 字体**，并把它们都交给 dompdf。默认示例只实际用到 3 个 KaTeX face，公式测试只用到 2 个，普通文字甚至 0 个。这些字体还会作为未使用的对象进入 PDF，使 PDF 明显变大。
3. **字体请求串行等在内容就绪之后。** 原流程先等 Mermaid、图片和 `document.fonts.ready`，再开始下字体；`dompdf` 的 `import()` 也先于字体加载完成才继续。每个等待都叠加在冷启动上。
4. **新版 Common 字库会被旧 Service Worker 的旧缓存遮住。** 旧 SW 在安装新版本期间仍控制页面，同路径的旧 Common TTF 会先命中旧 Cache Storage；新版代码已认为「浏」在 Common 中，可能出现缺字。

## 修改

- 用 fontTools 重新生成两个 Common 子集字体，字符集从 3,872 扩到 4,182 字：补齐《通用规范汉字表》一级字表的 119 个缺口，并覆盖该字体实际能提供的 ASCII/假名；`pdfFontCoverage.ts` 从新的 cmap 合并结果重新生成。
  - `SourceHanSansSC-Regular-Common.ttf` 2,042,024 → 2,109,416 B
  - `NotoSansSC-Bold-Common.ttf` 1,364,716 → 1,434,276 B
  - 字表来源：<https://github.com/ben-hua/general_standard_chinese>（`gsc_level_1.txt`，3,500 字，已全部覆盖）。
- `collectUsedKatexFontFiles(container)`：读取 `.katex-html` 的 computed `font-family` / `font-weight` / `font-style`，只下实际用到的 KaTeX face。不再无条件加载 20 个。`getComputedStyle` 用的是实际用于排版的 CSS，不做类名猜测。
- 只在文档出现 `pre/code/kbd` 时才加载 JetBrains Mono；有公式才加载 KaTeX。
- `loadTextPdfFontConfig` 改为按路径缓存 Font Bytes，再按需组装 FontConfig；保留 `useFull` 时完整字体回退。
- 首帧后先计算字体需求并启动字体下载，再继续等 Mermaid/图片/`document.fonts.ready`；Mermaid 完成后重新检查一次（它会新增文本）。`dompdf` import 与字体下载并行。
- Common 字体 URL 加 `?v=2`；`generate-offline.mjs` 的预缓存 URL 同步带 query。这样旧 SW 的旧子集缓存 miss，安装新 SW 期间也不会拿旧字体。两个文件里的常量都有注释要求同步。
- 没有改完整字体回退、文字版 PDF 结构、Service Worker 预缓存范围或离线策略。

## 基准

环境：真实 Chrome 无头、独立 profile、生产环境；未做网络限速（测试机到站点约 120–150 KB/s）。独立运行多次；仅作同一环境前后对照，不是受控网络实验。

| 场景（生产） | 优化前 | 优化后 |
| --- | --- | --- |
| 页面刚加载，SW 仍在预缓存时立即导出（默认示例） | 77.8 s | 28.3–29.1 s |
| 等 `navigator.serviceWorker.ready` 后导出（默认示例） | 66.7 s | 0.511 s |
| 同页面再次导出 | 5.0 s（首次触发完整字体时）/ 0.36 s（SW 就绪） | 0.357 s |

服务 Worker 就绪后，第一次导出也只需约 0.51s：它已经用全新的 Common 字库（`?v=2`）预缓存过。

字体请求数（同一个页面，一次导出的网络/`performance` 记录）：

| 文档 | 优化前 | 优化后 |
| --- | --- | --- |
| 默认示例 | 4 个基础字体 + 20 个 KaTeX | 2 Common CJK + 2 mono + 3 KaTeX |
| 只有公式 | 4 个基础字体 + 20 个 KaTeX | 2 Common CJK + 2 KaTeX（无 mono） |
| 纯文本 | 4 个基础字体 + 20 个 KaTeX | 2 Common CJK |
| 含「龘靐」的生僻字 | 2 完整 CJK + 4 基础 + 20 KaTeX | 2 完整 CJK（仍走回退） |

PDF 体积（同一文档）：

- 默认示例：148,550 → 85,374 B
- 公式测试：98,501 → 23,831 B
- 30 节长文：110,810 → 36,713 B

## 验证

- `web/scripts/pdf-performance-check.mjs`（16 断言）：真实 Chrome 中默认示例只请求 Common CJK、不请求完整字体；默认示例 KaTeX ≤5（实际 3）；公式文档只用 2 个 KaTeX face 且不加载 mono；纯文本既不加载 KaTeX 也不加载 mono；含「龘靐」仍会请求完整字体；0 console error。
  本地与线上均通过（线上测试注入 DNT，`site_events` 维持 231）。
- `web/src/utils/textPdfOptions.test.ts` 补充「浏览器 + ASCII ! ^」不触发完整字体的断言。
- `tsc --noEmit`、`npm run build` 通过；构建 390 URL / 21.2 MB，SW version `00bebee0d0e8`。
- `web/scripts/offline-check.mjs` 本地通过：离线缓存包含新版 Common 字体，断网 PDF 导出仍能生成有效文字 PDF。
- 线上回归：`pdf-performance-check.mjs https://markdowntopdf.cn` 通过，0 console error；`current/REVISION` = `4037e00f738580d6fc559ea58a9a7c3ce8e7fac8`，`/health` 200，service active、`NRestarts=0`，测试前后 `site_events` 都是 MAX(id)=231 / COUNT=231。

## 仍需注意

- 新用户的**首次**导出仍要下载约 2.1–2.4MB 的 Common 字库（压缩后）。测试机带宽很慢时仍然约 28 秒；这是首访网络成本，不是逻辑瓶颈。等页面背景预缓存或再次访问后，导出约 0.5 秒。本次没有把字库改成按文档动态子集，因此不引入新的构建/运行时依赖。
- 生僻字回退到完整字体仍未优化（约 15.27MB，本次线上测试约 69 秒）；本轮先把最常见的中文路径修好，后续如需覆盖可做「Common → Medium → Full」多级字库或浏览器端子集化。
- Service Worker 首次预缓存仍是 21.2MB 的后台任务；它和首次导出有带宽竞争。本次通过提前并行与缓存版本修正降低风险，未改预缓存范围与离线承诺。
