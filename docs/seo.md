# SEO 优化：双语指南、结构化数据与运行时一致性

日期：2026-12-22

## 审计结论

- 移动端 Lighthouse SEO 为 100，基础技术项（title、description、robots、canonical）已达标；但这只覆盖最低限度。站点的实际搜索流量还缺可被检索的长尾内容、首页语义标题和更完整的实体关系。
- 首页是 SPA：`<noscript>` 和静态 metadata 有 H1，但浏览器渲染后的 DOM 没有 H1，也没有 `<main>`。Googlebot 执行 JS 后看到的首页缺主标题语义。
- `index.html` 的 WebApplication / Organization JSON-LD 缺 `screenshot`、`softwareHelp`、`logo`，也没有独立 WebPage 节点；help/terms/privacy 已有页面级 schema，但主页没有。
- 切换界面语言时 `usePageSeo` 会更新 title/description/canonical，但 `og:locale` 始终是静态的 `zh_CN`。
- sitemap 只有首页、帮助、条款、隐私 4 个 URL；没有覆盖“Markdown 转 PDF 公式/表格/Mermaid”这类高意图长尾查询的落地内容。
- 页面 meta 文案长度与初始 HTML / 运行时 JSON 不完全一致：静态 title 为 “Markdown转PDF - 免费在线 Markdown 转 PDF 工具”，运行时改成更短的 “Markdown转PDF转换器 - 免费在线工具”；描述也有两套。

## 本轮修改

### 双语指南页（静态 HTML，不依赖 JS）

新增两个可被爬虫直接读取的落地页：

- 中文：`/guides/markdown-to-pdf/`
- 英文：`/en/guides/markdown-to-pdf/`

内容包括三步操作（HowTo）、可保留的格式矩阵（表格、KaTeX、Mermaid、代码块、图片、富文本粘贴）、文字版与图片版 PDF 的区别、5 条排错建议和 6 个可见 FAQ。页面提供双向 `hreflang`（`zh-CN`、`en`、`x-default`）、可见语言切换、面包屑和返回编辑器/帮助的链接。样式在 `/guides/guide.css`，不使用前端框架脚本。

每页输出 Article + HowTo + FAQPage + BreadcrumbList + WebPage + Organization 的 JSON-LD；sitemap 加入两个 URL 和 `xhtml:link` alternate；`llms.txt` / `llms-full.txt` 同步收录；首页 `<noscript>` 加中文指南内链。指南页会自动被 Vite 复制、Service Worker 预缓存。

### 首页语义和结构化数据

- `Editor.tsx` 增加仅屏幕阅读器可见的 `<h1 className="sr-only">{t('meta.title')}</h1>`；`App.tsx` 的首页编辑列改为 `<main>`。`/help` 等页面本来就有可见 H1 和 main。
- 首页 JSON-LD 新增 WebPage（与 WebSite / WebApplication 的关联、`primaryImageOfPage`、`dateModified`）；WebApplication 增加 `screenshot`、`softwareHelp`、`dateModified`；Organization 增加 512px `logo`。
- 首页中英文 `meta.title` / `meta.description` 与静态 HTML、OG、Twitter、WebPage JSON-LD 统一；中文 title 保留 `Markdown转PDF` 和“免费在线”关键词，description 控制到约 80 字符，英文约 155 字符。
- `pageSeo.ts` 新增 `getOpenGraphLocale`（`zh-CN` → `zh_CN`，Arabic 无地区时用 `ar_AR`）；`usePageSeo` 在语言切换时同步 `og:locale`、title、description 和 canonical。

## 验证

新增 `web/scripts/seo-check.mjs`：168 项断言覆盖：

- 首页、`/help`、`/terms`、`/privacy` 的静态与运行时 title/description/canonical/robots/OG/Twitter；
- 首页 JSON-LD 的 WebSite、WebPage、WebApplication、Organization、screenshot、softwareHelp、logo；
- 浏览器的单一 H1 与 main landmark、中文/英文切换后的 title/description/h1/og:locale/html lang；
- 两个指南页的语言、canonical、hreflang 互指、Article/HowTo/FAQPage（6 个）与可抓取正文；
- sitemap 中所有 URL 能返回 200、robots 允许抓取、llms 文件收录指南；
- 0 console error。

同时保留原有 `pageSeo.test.ts`（新增 OG locale 单测）以及 28 语言、编辑体验、响应式、离线等回归。Lighthouse SEO 仍为 100；本轮优化的是 Lighthouse 100 覆盖不到的语义、实体和长尾内容。

线上验证：20261222T083745Z（`REVISION 647cf4f`）上 `seo-check.mjs` 168 断言通过；Lighthouse SEO 100。首次线上运行发现测试等待时机问题（`Page.reload` 后旧 `.cm-content` 让 title 先于懒加载 Editor 的 H1 被观察到），改为等待 title 与 H1 同时匹配（commit `9a968f8`）后通过。测试设置 DNT，无新增 site_events（基线 #217）。
