# Markdown to PDF Converter

一个现代化的Markdown转PDF Web应用，使用React技术栈构建。

## 功能特性

- 📝 **实时Markdown编辑器** - 支持语法高亮和行号显示，点击或拖动行号可选中整行/多行（Shift 可扩展选区）
- 👁️ **实时预览** - 支持GitHub风格的Markdown渲染
- 📄 **PDF导出** - 一键导出真正的文字版 PDF（可选中、复制、搜索），支持中文、页码、PDF 书签/大纲、内部锚点跳转、PDF 元数据与标签结构、跨页重复表头与标题防孤立
- 💾 **本地自动保存** - 编辑内容自动保存在浏览器本地，刷新或重新打开后仍在
- 🗂️ **多文档管理** - 新建 Markdown 文档，在侧边栏切换、重命名和删除
- 📦 **导出全部 Markdown** - 左侧栏一键把全部本地文档打包为 ZIP：每篇一个 `.md` 文件，附 `manifest.json` 元数据（标题、时间、文件名）；内容不上传
- 📴 **离线可用** - 第一次在线访问后由 Service Worker 缓存完整应用（含预览、画图、PDF 导出与字体），断网刷新仍可使用；工作表编辑器在首次在线打开后缓存；支持安装为 PWA
- 🌍 **多语言界面** - 支持 28 种语言（含繁體中文、日本語、Español、Français、Português，以及藏语、维吾尔语、蒙古语、哈萨克语等少数民族语言），自动检测浏览器语言并支持 RTL
- 🧩 **增强 Markdown 渲染** - GFM 表格/任务列表/脚注、代码高亮、KaTeX 公式、Mermaid 图表、内联 HTML、标题锚点
- 🎨 **内置画图** - 点击编辑器顶部「画图」打开 Excalidraw 画板，手绘流程图/草图后以 PNG 插图插入文档，预览与 PDF 导出都可显示；预览中点击已插入的画图可重新打开对应画板并原地更新图片
- 🧠 **思维导图** - 「思维导图」视图可按文档的标题和列表自动生成可交互思维导图，支持缩放、折叠、节点编辑/添加子节点/删除（直接回写 Markdown）与下载 SVG；默认显示到第二级，第二级节点默认折叠（更深子节点点击展开）；正文也支持 Mermaid mindmap 代码块
- 🎞️ **幻灯片演示** - 顶部「演示」进入 16:9 视图：固定 1440×810 逻辑画布等比缩放；「放映」隐藏全部界面和指针，支持 B/W 黑屏、大纲跳页、当前页溢出提示、全体放映前检查、编辑器插入分页和 16:9 幻灯片 PDF 导出；按标题层级或显式分隔线抽取页面，H1 封面、长节续页，正文、代码、公式、Mermaid、表格与图片照常渲染；`5.` 等有序列表自定义起始序号在预览、PDF 与演示中均保留；支持经典、午夜、纸感、薄荷、极光 5 套主题
- 🔠 **字体缩放** - 编辑器工具栏提供 A− / A+ 与当前比例按钮，只缩放编辑区内的文字（80%–200%），其他界面与预览保持不变；设置保存在本地，导出 PDF 版式不受影响
- 🧠 **发送到 DeepSeek** - 左侧栏「用 DeepSeek 继续讨论」把编辑器选中的文本（没有选区时为当前文档全文）通过 `chat.deepseek.com/?q=` 带入新对话输入框；编码后 URL 超过 6000 字符时改为复制文本并打开首页，且提供手动复制弹窗
- 🧩 **web-lmstudio 文本协同** - 编辑器视图栏的「用 web-lmstudio 协同」会打开 `/web-lmstudio/index.html`；有选区时带选区，否则带全文。web-lmstudio 通过同源 BroadcastChannel 读取上下文，回答可「替换选区 / 替换全文 / 插入到编辑器」，且保留编辑器撤销。也可在模型库连接 LM Studio 本地 OpenAI 兼容服务，让对话真实走本地模型流式生成
- 📋 **粘贴图片** - 在编辑器中粘贴剪贴板里的截图或图片，会插入 Markdown 图片引用并在文末追加 data URL 定义；支持一次粘贴多张，超过 2 MB 提示。没有纯文本的截图/复制图片优先按图片内嵌
- 📝 **富文本粘贴** - 从网页、Google Docs、Word、Excel 复制的带格式内容转为 Markdown：标题、粗体/斜体/删除线/下划线、链接、图片、嵌套列表、引用、代码块与 GFM 表格；不安全的脚本、事件属性与 `javascript:` 链接会被剔除；纯文本/Markdown 源码仍原样粘贴
- 🧾 **GFM 表格容错** - 支持省去表格首尾 `|`；当说明文字与表头挤在同一行（如「兼容这种表格 | 异常 | …」且下一行分隔行少一列）时，自动把说明文字拆成段落并恢复 3 列表格。源 Markdown 不改写，表格编辑、预览、PDF 与幻灯片都生效
- 🧮 **前端 Web 表格（Univer）** - 预览中的 GFM 表格可点「用表格编辑」，只把值和列对齐写回原 Markdown；可插入完整工作表并在 `/sheets/:id` 独立编辑（公式、样式、多个 sheet），编辑器与独立页共用同一份本地 SheetDoc，同浏览器多标签页实时同步；按需加载 Univer，PDF 仍走静态文字版表格
- 💧 **文字水印** - 支持对角平铺文字水印设置；登录后默认开启并以用户名为水印文字，可手动修改或关闭；预览中的水印铺满整个文档，滚动到下一页屏幕仍然可见
- 📊 **站点统计** - 匿名统计页面浏览、独立访客、PDF 导出与新建文档，提供 `/stats` 仪表盘；生产环境使用百度统计（遵循 Do Not Track）。当前 `SHOW_SITE_STATS=false`，仪表盘入口暂不公开展示
- 📚 **帮助、协议与隐私** - 页脚提供帮助页面（基本使用、数据本地保存、安全与隐私）、服务协议和隐私政策入口，以及「问题反馈-盗愚斎」专题链接；隐私政策「数据使用方式」明确说明不会上传用户文档等数据，服务端仅处理注册、登录、账号认证及匿名统计，其余数据操作在浏览器本地完成
- 🔐 **用户认证** - 完整的登录和注册系统
- 📁 **文件上传** - 支持拖拽上传Markdown文件
- 📱 **响应式设计** - 适配各种屏幕尺寸：小于 1024px 时侧栏改为抽屉，视图与格式工具栏单行横向滑动，触屏按钮高度至少 44px
- 🛣️ **路由系统** - 支持独立页面访问登录和注册

## [Live](https://markdowntopdf.cn/)

部署架构、上线步骤和验收记录见 [部署方案](docs/deployment-plan.md)。

## 技术栈

- **React 18** - 现代化的React框架
- **TypeScript** - 类型安全的JavaScript
- **Vite** - 快速的构建工具
- **Tailwind CSS** - 实用优先的CSS框架
- **Zustand** - 轻量级状态管理
- **React Router** - 客户端路由
- **React Hook Form** - 表单处理
- **Lucide React** - 现代化图标库
- **React Markdown** - Markdown渲染
- **dompdf.js（WASM）** - 文字版 PDF 生成（默认）；jsPDF + html2canvas 保留为图片版回退
- **Excalidraw** - 按需加载的手绘画图板
- **Markmap** - 按需加载的 Markdown 思维导图渲染

## 快速开始

### 安装依赖

```bash
npm install
```

### 启动开发服务器

```bash
npm run dev
```

应用将在 http://localhost:3000 启动

### 构建生产版本

```bash
npm run build
```

## 项目结构

```
src/
├── components/          # React组件
│   ├── Editor.tsx      # 主编辑器组件
│   ├── Sidebar.tsx     # 侧边栏组件
│   ├── LoginModal.tsx  # 登录模态框
│   └── MarkdownPreview.tsx # Markdown预览组件
├── stores/             # 状态管理
│   ├── authStore.ts    # 认证状态
│   └── editorStore.ts  # 编辑器状态
├── utils/              # 工具函数
│   └── pdfGenerator.ts # PDF生成工具
├── App.tsx             # 主应用组件
├── main.tsx            # 应用入口
└── index.css           # 全局样式
```

## 使用说明

1. **编辑Markdown** - 在编辑器中直接输入或粘贴Markdown内容
2. **新建文档** - 点击侧边栏的「新建 Markdown 文档」；也可以在侧边栏点击已有文档切换，或点击删除按钮移除
3. **文件上传** - 点击"click to browse"或拖拽文件到编辑器；顶部「上传」会把文件作为新文档打开
4. **预览内容** - 点击「预览」查看渲染效果
5. **导出PDF** - 点击「下载 PDF」按钮生成PDF文件
6. **用户认证** - 访问 `/login` 或 `/register` 进行登录/注册
7. **模态框登录** - 在侧边栏点击「登录 / 注册」或顶部 Login 打开登录页

## 开发说明

### 状态管理

- `authStore` - 管理用户登录状态
- `editorStore` - 管理本地文档列表、当前文档内容和自动保存状态

### 本地文档与自动保存

- 文档列表和当前文档保存在 `localStorage` 的 `mdp_workspace_v1` 键中，不会上传到服务器。
- 编辑停止约 400ms 后自动保存；切换文档、页面隐藏或关闭时也会立即写入。
- 上传 `.md` / `.markdown` / `.txt` 文件会新增一篇文档，不会覆盖正在编辑的内容。
- 侧栏「导出全部 Markdown」可一键下载 ZIP：每篇一个 `.md` 文件与 `manifest.json`；包含刚输入、尚未触发自动保存的最新内容。
- 浏览器本地存储不足时会显示「自动保存失败」提示，当前编辑内容仍保留在页面中。

### 多语言

- 支持：English (US)、简体中文、繁體中文、日本語、Español、Français、Português、Deutsch、Italiano、Nederlands、Polski、Русский、Українська、한국어、العربية、हिन्दी、Bahasa Indonesia、Bahasa Melayu、Türkçe、Tiếng Việt、ไทย、Svenska、Čeština、עברית、བོད་སྐད、ئۇيغۇرچە、Монгол хэл、Қазақша。
- 新增的藏语、维吾尔语、蒙古语、哈萨克语统一使用中华人民共和国国旗；维吾尔语使用 RTL 排版。
- 未手动选择语言时，每次加载按浏览器/系统语言自动匹配；自动检测不会写入存储，只有用户在切换器中主动选择后才用 `localStorage` 的 `i18nextLng` 记住该选择（清除后重新跟随系统）。首页顶部和登录/注册页右上角都有语言切换器。
- 阿拉伯语、希伯来语自动切换为 RTL 排版；页面 `lang` / `dir` 会随语言更新，浏览器标签标题与描述也会同步翻译。
- 语言包在 `web/src/i18n/locales/*.json`，由 `web/src/i18n/locales.test.ts` 检查各语言键值与占位符是否一致。

### 站点统计

> 当前 `web/src/config/features.ts` 中 `SHOW_SITE_STATS=false`：页脚与帮助页不再显示「站点统计」入口，访问 `/stats` 会重定向到首页。匿名事件采集与后端统计 API 保持不变；把开关改回 `true` 即可恢复。

- 页脚「站点统计」进入 `/stats` 仪表盘，展示今日/累计的页面浏览、独立访客、PDF 导出、新建文档，以及最近 7/30/90 天每日浏览量和热门页面。
- 前端在路由切换、成功导出 PDF、新建文档时向 `POST /api/stats/events` 上报匿名事件；访客标识是浏览器本地随机 UUID（`mdp_visitor_id`），不记录 IP、账号等个人数据，并尊重 Do Not Track。
- 生产环境还使用百度统计做访问分析：只在 `markdowntopdf.cn` / `www.markdowntopdf.cn` 且浏览器未发送 Do Not Track 时加载，关闭自动 PV，由 SPA 路由切换手动上报（`/stats` 除外）。百度统计按其自身隐私规则处理访问数据，详见 `/privacy` 的「第三方访问统计」。
- 统计按 UTC+8 自然日聚合，由 `GET /api/stats/summary?days=30` 返回；`/stats` 页面自身不计入页面浏览。
- 后端新增 `site_events` 表和统计 API，应用启动时自动建表，无需手动迁移。

### Markdown 格式支持

- CommonMark + GitHub Flavored Markdown：1–6 级标题、粗体/斜体/删除线、行内代码、链接/自动链接/引用式链接、图片、有序/无序/嵌套列表、任务列表、引用块、表格与列对齐、脚注、转义字符。
- 代码块：支持围栏代码块与语言标记，使用 highlight.js 做语法高亮；未知语言按纯文本显示。
- 数学公式：行内 `$...$`、块级 `$$...$$`，以及标记为 `math`、`latex`、`katex` 的围栏代码块，使用 KaTeX 渲染。
- Mermaid 图表：标记为 `mermaid` 的围栏代码块会渲染为 SVG；源码有误时显示错误块。预览与 PDF 导出都会展示。
- 内联 HTML：经 rehype-raw 解析并用白名单清洗（例如 `<sup>`、`<kbd>`、`<details>`）；HTML 注释不显示，脚本、事件属性和 `javascript:` 链接会被移除。
- 标题自动生成 GitHub 风格锚点 id，手动目录链接（如 `[Overview](#overview)`）可在预览中跳转。
- 表格支持 `:---` / `:---:` / `---:` 列对齐；PDF 导出与预览使用同一套渲染组件。

### PDF生成

默认走纯前端的**文字版 PDF**管线（`dompdf.js`，Web Worker + WASM）：在浏览器中量取已渲染的 DOM，输出可选中、可复制、可搜索的矢量文字，并嵌入中文（正文 Source Han Sans SC、粗体 Noto Sans SC）、代码（JetBrains Mono）与 KaTeX 字体子集。支持自动分页（标题与后续内容保持同页、跨页表格重复表头、代码块按行断页）、页码、文档元数据、链接与 Tagged PDF；文字水印也会作为真实文字在每页绘制。导出后还会根据标题生成**分层 PDF 书签**，并把文档内 `#锚点` 链接改成跳转到对应页的内部链接。正文和导出都在浏览器本地完成，不会上传。

实现上：

1. 用统一的 `MarkdownDocument` 组件在离屏容器中渲染 Markdown
2. 等待图片、Mermaid 图和字体加载完成，并为长代码块补充安全断行点
3. 调用 dompdf.js 生成 PDF，带上页码、元数据、文档语言、水印等导出选项
4. 首次导出时按需加载 `web/public/fonts/` 下的中文字体、JetBrains Mono 代码字体（SIL OFL，许可见同目录）和 KaTeX 字体；默认使用覆盖常用 3500 字 + 标点/假名的轻量字体子集，若文档包含子集外的汉字则自动切换到完整字体，避免缺字
5. 用 pdf-lib 在导出的 PDF 上补写书签大纲；书签的目标页取自 Tagged PDF 结构树中每个标题的真实页码，内部锚点则从 dompdf.js 生成的 URI 注解改写为页内目标

如果文字版管线在旧浏览器等环境下失败，会回退到旧版 `jsPDF` + `html2canvas` 图片版：

1. 将Markdown渲染为HTML
2. 使用html2canvas将HTML转换为图片
3. 使用jsPDF将图片转换为PDF

### 样式系统

使用Tailwind CSS进行样式管理，自定义组件类：

- `.btn-primary` - 主要按钮样式
- `.btn-secondary` - 次要按钮样式
- `.input-field` - 输入框样式
- `.modal-overlay` - 模态框遮罩
- `.modal-content` - 模态框内容

## 许可证

MIT License

## SEO 与 GEO

- `web/public/robots.txt` 允许搜索引擎与 AI 爬虫抓取公开页面，并排除登录、注册、统计与 API 路径。
- `web/public/sitemap.xml` 收录首页、帮助、服务协议、隐私政策以及中英文指南，带 `xhtml:link` hreflang；`web/public/og-image.png` 提供 1200×630 社交分享图。
- `web/public/llms.txt` 和 `web/public/llms-full.txt` 面向生成式引擎（GEO / Generative Engine Optimization）提供站点事实、页面索引、使用方法与 FAQ，并收录双语指南。
- 新增双语检索落地页 `/guides/markdown-to-pdf/` 与 `/en/guides/markdown-to-pdf/`：静态 HTML，涵盖三步转换、支持格式、文字版/图片版 PDF 区别、排错建议和 6 个 FAQ；输出 Article + HowTo + FAQPage + BreadcrumbList JSON-LD 与双向 hreflang，入口见 sitemap 与 `llms.txt`。
- `web/src/seo/pageSeo.ts` / `usePageSeo.ts` 按路由与界面语言更新 title、description、canonical、`og:locale`、Open Graph、Twitter Card 与 robots 指令；帮助页输出 HowTo + FAQPage + BreadcrumbList 结构化数据，条款与隐私页输出 WebPage 结构化数据；登录、注册、统计页为 noindex。
- `web/index.html` 内嵌 WebSite / WebPage / WebApplication / Organization JSON-LD（含 screenshot、softwareHelp、logo）、`<noscript>` 静态内容与完整分享标签；首页在运行时提供唯一的隐藏 H1 和 `<main>`。
- `npm run build` 在 Vite 构建后执行 `web/scripts/prerender-seo.mjs`，为 `/help`、`/terms`、`/privacy` 生成带正文、页面级 meta 与 JSON-LD 的静态 HTML，不执行 JavaScript 的爬虫也能读取内容。

## 性能

- 首屏入口 JS 由约 2.6MB 降至约 167KB（gzip 约 61KB）；首屏 HTML 内置同步样式与 `boot-screen`，脚本加载前即可显示加载界面，并由 App 挂载后移除。
- 路由页面、编辑器、Markdown 预览、PDF 导出（文字版/回退版）和非内置语言包均按需加载：`React.lazy`、动态 `import()`。语言包仅内置 English、简体中文、繁體中文，其余 25 种在切换时加载。
- `vite.config.ts` 生成 manifest，`scripts/prerender-seo.mjs` 为首页注入 Editor chunk 的 `modulepreload`（兼容 Vite 的 hashed dynamic-entry manifest 结构）；侧栏 logo 与 favicon 改用 4KB 的 WebP。
- Preview / 演示 / 思维导图 / 画图四个重型视图仍按需懒加载；指针悬停或键盘聚焦对应按钮时预取 chunk，不改变视图，也不影响首屏请求数。
- Nginx 开启 `gzip_comp_level 6`，进一步降低 JS/CSS 传输体积。
- PDF 导出的常用字库补齐《通用规范汉字表》一级字表并覆盖 ASCII/假名（4,182 字），默认示例不再误触发 15.27MB 的完整 CJK 字库；KaTeX 与等宽字体只在文档实际使用其字形时加载，首帧后即并行启动字体下载。详见 [`docs/pdf-performance.md`](docs/pdf-performance.md)。

## 编辑体验

- 打开/新建/切换文档后自动聚焦编辑器；Tab 缩进、Shift+Tab 反缩进；Cmd/Ctrl+S 立即保存；Cmd/Ctrl+Z / Shift+Cmd/Ctrl+Z 撤销重做；Cmd/Ctrl+F 搜索。
- 点工具栏按钮不会丢失选区与焦点；每个文档保留自己的撤销历史与滚动位置，切换预览再回来也能继续撤销。
- 工具栏按钮补齐了本地化 `aria-label`，编辑器/预览/全屏切换有 `aria-pressed` 状态。
- 编辑体验的自动化测试见 [`web/scripts/editor-experience-check.mjs`](web/scripts/editor-experience-check.mjs)，测试设计与验收记录见 [`docs/editor-experience-test-plan.md`](docs/editor-experience-test-plan.md)。

## web-lmstudio 文本协同

- 编辑器视图栏在「画图」之后提供 **「用 web-lmstudio 协同」**：使用当前 CodeMirror 选区；没有选区时用当前文档全文。点击后在新标签页打开 `/web-lmstudio/index.html?session=…&editor=…`。
- 子应用（`web-lmstudio/`，构建产物同步到 `web/public/web-lmstudio/`）通过同源 BroadcastChannel 索取上下文，并显示「EDITOR CONTEXT」卡片与「润色 / 更简洁 / 提炼要点 / 续写 / 译成英文」快捷动作。生成后可一键「替换选区 / 替换全文」或「插入到编辑器」。
- 写回由 CodeMirror 事务完成、进入撤销栈；会校验原范围与当前文档：选区已变时唯一匹配替换或插入到光标，全文已变时拒绝覆盖；不会改到另一篇文档。多编辑器标签页用 `editorId` 隔离。
- web-lmstudio 的「模型库 → LM Studio 本地服务」现在可 `GET /v1/models` 测通、选择模型并启用，对话用 SSE 真实流式调用 `/v1/chat/completions`（支持停止、首字/tok/s、错误块）；未启用时仍是明确标注的演示回复。**WebGPU 模型目录/下载/加载仍为设计演示**；Beta 默认隐藏这些入口，设计预览可加 `?mode=design`。
- 28 个 locale 新增 9 个 `webLmStudio.*` 文案键；手写测试 `webLmStudioLink.test.ts`、协同 E2E `verify-editor-collab.mjs`（10 断言）全部通过。
- 完整设计、协议、冲突处理与验证见 [`docs/web-lmstudio-integration.md`](docs/web-lmstudio-integration.md)；子应用说明见 [`web-lmstudio/README.md`](web-lmstudio/README.md)。

## 手机端

- 宽度小于 1024px 时左侧文档侧栏收起：点编辑器标题左侧的菜单按钮打开抽屉，可新建、切换、删除文档以及登录、使用 DeepSeek 链接；点遮罩、关闭按钮或按 Esc 收起，焦点会回到菜单按钮。
- 视图切换栏与格式工具栏在窄屏为单行横向滑动，视图名称不换行；顶栏的图标按钮保留 `aria-label` 与 title 提示。
- 语言下拉在手机宽度下变为视口内的面板；弹窗超过视口高度时内部滚动；触屏设备的按钮最小高度 44px；首页使用 `100dvh` 并适配软键盘弹出。
- 适配细节与验证见 [`docs/responsive-layout.md`](docs/responsive-layout.md)。

## 前端 Web 表格（Univer）

- 左侧栏「工作表」进入 `/sheets`：新建、打开、复制引用、删除本地工作表。`/sheets/:id` 是独立 Univer 编辑页，支持公式、数字格式、样式、合并、冻结、列宽和多个 sheet；标题可行内修改，自动保存到 IndexedDB 并显示保存时间。删除仍被文档引用的表时会提示引用数量。
- 编辑器格式工具栏的表格图标「插入工作表」可在光标处插入 `sheet` fenced block（带 ID 引用和自动生成的 GFM 回退表）；预览显示当前工作表数据与「打开编辑」入口，PDF 走同一份静态预览，不加载 Univer。
- 预览中的普通 GFM 表格有「用表格编辑」按钮：打开 Univer 表格弹层，保存时只写回**值和列对齐**；未改的行和分隔行保持原样，写入经过 CodeMirror transaction，可撤销。公式只写回显示值（会先确认）；颜色、合并等格式不写回。
- 同一份 SheetDoc 由编辑器嵌入块与独立页共享；同浏览器标签页通过 BroadcastChannel 刷新，revision 冲突/其他标签页更新会提示 reload，不静默覆盖。`export-all` ZIP 会额外包含被引用的 `sheets/<id>.json` 并刷新正文里的回退表。
- 不含多人实时协同，不支持 `.xlsx` 导入/导出。Univer chunk 按需加载，并从 Service Worker 首次安装的预缓存中排除；未在线打开过工作表时离线进入 `/sheets/:id` 会显示提示而不是崩溃。
- 设计、数据模型、实现与验证见 [`docs/web-sheet.md`](docs/web-sheet.md)；选型与后续多人协同的备选方案见 [`docs/web-sheet-collaboration.md`](docs/web-sheet-collaboration.md)。

## 画图

- 编辑器顶部提供「画图」按钮，按需加载 Excalidraw 画板（不进入首屏包）。
- 画完后点击「插入到文档」：当前画布导出为 PNG，并以 Markdown 引用式图片插入光标处；PNG 数据放在文档末尾的引用定义中，正文保持可读。
- 每个文档记住最近一次画图场景，关闭画板或刷新后重新打开可继续编辑。新插入的每张画图还绑定独立场景；预览中点击图片或右上角「编辑画图」可重新打开该场景，点「更新图片」会原地替换原 PNG 定义，不新增图片、不改变引用 label 或 alt。
- 升级前没有独立场景的旧图片会回退到文档最近一次场景并显示提示；关闭或保存后会绑定到该图片。
- 画图功能自动化验证见 `web/scripts/drawing-integration-check.mjs`，点击图片重新编辑的验证见 `web/scripts/drawing-edit-check.mjs`（23 断言）；设计与结果见 `docs/drawing-integration.md`、`docs/drawing-edit.md`。

## 幻灯片演示

- 编辑模式顶部新增「演示」标签，打开覆盖全窗口的 16:9 slides 预览/准备态。顶部居中显示当前页标题（无标题时回退到文档名），不再显示页数；检查、大纲、导出幻灯片 PDF、放映、主题、全屏和退出入口保留。底部有上一页/页码/下一页。
- 「放映」从当前页开始并隐藏所有工具栏和鼠标指针；移动鼠标短暂显示控制层，2.5 秒无操作后再次隐藏；`Esc` 结束放映回到预览。放映中 `B` 切黑屏、`W` 切白屏，再按一次、`Esc` 或点击屏幕恢复。预览或放映都可用 `G` 打开大纲并直接跳页。
- 逻辑画布固定为 1440×810，外层只按窗口高度/宽度等比缩放。改变窗口或进入全屏不改变字号、换行和是否溢出；H1 的 `vw/clamp` 字号已改为固定逻辑字号。屏幕播放、隐藏测量和 PDF 导出共用同一个 `SlideCanvas`。
- 主翻页键（左右方向键、PageUp/PageDown、空格、Shift+空格、Enter）、上一页/下一页按钮和 `Home`/`End` 永远只翻页并回到目标页顶部。`ArrowDown`/`ArrowUp` 仅作为长页阅读滚动（每次 10%），到边界才翻页；滚轮在页内滚动，到边界后一次连续手势最多翻一页。上一页/下一页的禁用态只由页码决定。
- 当前页超出画布时，检查按钮变为琥珀色并在悬停/无障碍文本中给出「本页超出画布 +N px」；「检查」会逐页在固定画布渲染并读取真实 `scrollHeight`/`scrollWidth`，列出溢出的页码、标题和超出量，点击可跳到该页。有溢出页时不生成缺内容的幻灯片 PDF。编辑器工具栏的「插入幻灯片分页」按钮会在当前行前插入 `<!-- slide -->`，用于手动控制分页。
- 有溢出或主题变化时只重新测量当前页；`MarkdownDocument` 的组件映射保持稳定，Mermaid + 文字超出一页时滚动不会重载图表。
- 幻灯片 PDF 导出使用与屏幕相同的主题和画布，`html2canvas` 截图后由 `jsPDF` 写成 960×540 pt、一页一张的 16:9 PDF，文件名 `文档名-slides.pdf`。导出代码按需加载；是图片型 PDF，暂不导出 PPTX。
- 内容抽取为确定性的本地 Markdown 解析，不调用 AI：先剥离引用定义（不让 base64 图片影响分页），再按出现至少两次的最深标题层级分页；没有标题时按块分组；含多条 `---` / `***` / `___` 或 `<!-- slide -->` 时按显式分隔分页。单条 `---` 在有标题的文档中仍视为普通水平线，避免默认文档被误切。
- 正文超过约 600 个非空白字符的章节会在顶层块边界拆为续页并重复标题；围栏代码块不被拆开。引用定义只回填到实际引用它的页面，跨页图片和脚注仍能解析。
- 自动按标题分页时，每个一级标题（`#`）会成为只含标题本身的独立封面页：水平垂直居中，字号放大到约 4.5rem；其后的正文保留并顺延到下一页，后续二级标题仍是普通内容页；显式分隔线模式不自动拆分 H1。
- 有序列表的显式起始序号会透传到 `<ol start>`，例如从 `5.` 开始的内容在演示中显示 5、6、7，而不是重置为 1；预览与 PDF 共用同一渲染修复。
- 实现：`web/src/utils/slidesExtraction.ts`、`web/src/components/SlidesView.tsx`、`web/src/components/SlideCanvas.tsx`、`web/src/utils/slidesPreflight.tsx`、`web/src/utils/slidesPdfGenerator.tsx`；设计与规则见 `docs/slides.md`、[演示功能优化方案](docs/slides-redesign.md)，测试见 `web/src/utils/slidesExtraction.test.ts`。
- 演示主题：右上角调色板按钮可选 5 套预定义样式（Classic / Midnight / Paper / Mint / Aurora），通过 `.slides-theme-*` 的 CSS 变量覆盖正文、标题、引用、表格与代码等配色；选择保存在浏览器 `mdp_slides_theme_v1`，下次演示沿用。实现见 `web/src/utils/slideThemes.ts` 与 `web/src/index.css`，测试见 `web/src/utils/slideThemes.test.ts`。

## 离线使用

- `web/scripts/generate-offline.mjs` 在构建后生成 `/sw.js`、`/offline-manifest.json`；安装时预缓存全站静态资源，导航支持 SPA 回退，离线状态通过浏览器缓存持续可用。
- Univer/工作表编辑器（`SheetCanvas` 等）不在安装时预缓存里：首次在线打开工作表时由 Service Worker 运行时缓存；因此「首次离线打开未缓存的 sheet」会有明确的无法加载提示，而不是静默失败。
- PWA：`web/public/manifest.webmanifest` + 192/512 图标；`main.tsx` 在页面 load 后注册 Service Worker，不阻塞首屏。
- 设计、缓存边界、测试与结果见 `docs/offline-support.md`；自动化检查为 `web/scripts/offline-check.mjs`。

## 质量验证

- 编辑体验：`web/scripts/editor-experience-check.mjs`，方案与结果见 `docs/editor-experience-test-plan.md`。
- web-lmstudio 协同：`web-lmstudio/scripts/verify-editor-collab.mjs`（编辑器选区 → 新标签页上下文 → 本地服务 SSE → 写回选区 / 插入 / 刷新 / 全文），说明见 `docs/web-lmstudio-integration.md`。
- 可用性：`web/scripts/availability-check.mjs`（生产 10 入口多轮探测）。
- 页面适配：`web/scripts/responsive-layout-check.mjs`（320–1440px、28 语言下 header 高度/溢出/可访问性回归，含手机抽屉、焦点、触控尺寸与 RTL），说明见 `docs/responsive-layout.md`。
- 思维导图：`web/scripts/mindmap-check.mjs`（大纲生成、懒加载、SVG 下载、HTML 安全、空状态与切回编辑），说明见 `docs/mindmap.md`。
- 思维导图编辑：`web/scripts/mindmap-edit-check.mjs`（选中、双击编辑、添加/删除节点、标题/列表结构回写、取消/Escape 与只读节点），说明见 `docs/mindmap.md`。
- 思维导图默认折叠：`web/scripts/mindmap-fold-check.mjs`（16 断言：二级默认折叠、根与二级可见性、点击圆点逐级展开三级/四级/五级、重新进入恢复默认折叠、0 console error），说明见 `docs/mindmap.md`。
- 导出全部：`web/scripts/export-all-check.mjs`（ZIP 内容、文件名去重/清理、manifest、未自动保存的当前编辑），说明见 `docs/export-all.md`。
- 幻灯片内容抽取：`web/src/utils/slidesExtraction.test.ts`（分隔线/标题层级、围栏代码、引用定义、长节拆页、块分组），说明见 `docs/slides.md`。
- 演示有序列表起始序号：`web/scripts/slides-list-check.mjs`（9 断言：两页演示的 `5.`/`10.` 起始、十进制样式、翻页、预览一致），说明见 `docs/slides.md`。
- 演示一级标题封面：`web/scripts/slides-title-check.mjs`（17 断言：H1 独立页、居中和放大、正文顺延、后续 H2 内容页、0 console error），说明见 `docs/slides.md`。
- 演示二级标题分页：`web/scripts/slides-subheadings-check.mjs`（14 断言：H1 多于 H2 时多个 H2 仍各自成页、H1/H2 打平时同样拆页、标题正文不丢、0 console error），说明见 `docs/slides.md`。
- 演示固定画布与放映：`web/scripts/slides-presentation-check.mjs`（76 断言：顶部只显示居中页标题、1440×810 逻辑画布与窗口缩放后版式不变、主翻页不滚动、大纲跳页、恢复上次页、放映态隐藏 chrome / 指针唤醒 / B·W 黑屏 / Esc、溢出检查与问题跳页、导出阻止、编辑器插入分页、16:9 PDF 页数/尺寸/图片、图片与连续 Mermaid 检查、宽表格内部溢出、取消检查不下载、Tab 焦点循环、0 console error），说明见 `docs/slides.md`。
- 演示导航与长页：`web/scripts/slides-scroll-check.mjs`（26 断言：主翻页始终翻页、ArrowDown 到边界才翻页、滚轮边界与单手势限制、末页不回弹、Mermaid + 文字溢出滚动不重载图表、0 console error），说明见 `docs/slides.md`。
- 演示画布与本地化：`web/src/utils/slideCanvas.test.ts`、`web/src/i18n/locales.test.ts`（28 语言、337 个 key，占位符一致）。
- 水印预览覆盖：`web/scripts/watermark-overlay-check.mjs`（10 断言：长文首屏、整篇覆盖高度、滚动到底后水印仍可见、0 console error），说明见 `docs/watermark-overlay.md`。
- 默认语言：`web/scripts/language-default-check.mjs`（未手动选择时跟随系统语言、自动检测不缓存、手动选择后持久化），说明见 `web/src/i18n/README.md`。
- 性能：`web/scripts/performance-check.mjs`（Editor modulepreload、四个重型视图懒加载、hover/focus 预取），方案与基准见 `docs/performance.md`。
- PDF 导出性能：`web/scripts/pdf-performance-check.mjs`（16 断言：默认示例不触发完整字库、只加载实际使用的 KaTeX face、无公式/无代码时不加载对应字体、生僻字仍回退完整字体），方案与基准见 `docs/pdf-performance.md`。
- 富文本粘贴：`web/scripts/rich-paste-check.mjs`（27 断言，HTML→Markdown、Google Docs/Excel/Word 兼容、安全清洗、选区替换、图片优先级），说明见 `docs/rich-paste.md`。
- GFM 表格兼容：`web/scripts/table-compat-check.mjs`（9 断言，说明文字与表头粘连、无外框 `|`、源偏移/表格编辑器入口），另有 `gfmTables.test.ts` 与 `MarkdownDocument.test.ts` 断言；说明见 `docs/table-compat.md`。
- SEO：`web/scripts/seo-check.mjs`（168 项断言：静态/运行时 metadata、JSON-LD、hreflang、双语指南、sitemap/robots/llms），方案见 `docs/seo.md`。
- Web 表格：`web/scripts/sheet-integration-check.mjs`（18 断言：独立表创建/编辑/公式/自动保存、编辑器插入引用块、刷新恢复、跨标签页同步、GFM 表格写回/对齐保留/撤销），说明见 `docs/web-sheet.md`。
- 可靠性与持久性：`web/scripts/storage-reliability-check.mjs`（刷新/跳转前 flush、配额失败恢复、1MB 文档、损坏数据回退、浏览器重启）；方案与结果见 `docs/reliability-test-plan.md`。
