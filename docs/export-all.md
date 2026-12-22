# 导出全部 Markdown

日期：2026-12-22

## 使用

左侧栏「新建 Markdown 文档」下方新增「导出全部 Markdown」按钮：

1. 点击按钮后，浏览器会下载 `markdowntopdf-markdown-YYYY-MM-DD-HHmm.zip`。
2. ZIP 内每篇本地文档对应一个 `.md` 文件（UTF-8，内容原样保存），并附带 `manifest.json`。
3. 导出完成后按钮恢复可点击，并显示「已导出 N 篇文档」；失败时显示错误提示，不会丢失文档。
4. 导出在浏览器本地完成，不会上传 Markdown 内容。

导航/列表顺序与侧栏一致（按 `updatedAt` 从新到旧）。导出读取的是编辑器 store 的当前内容，所以刚输入、尚未等到 400ms 自动保存的文本也会包含在 ZIP 中。

## ZIP 内容

| 文件 | 内容 |
|---|---|
| `<标题>.md` | 每篇文档的完整 Markdown 原文 |
| `manifest.json` | 导出格式、版本、导出时间，以及每篇的 `fileName`、`id`、`title`、`contentLength`、`createdAt`、`updatedAt` |

- 文件名规则：去除首尾空白、合并连续空白，把 `<>:"/\|?*` 与控制字符替换为 `-`，去掉末尾点/空格；空标题使用当前语言的「未命名文档」。
- 重名按大小写不敏感比较，第二篇起追加 ` (2)`、` (3)`；Windows 保留名（`CON`、`NUL` 等）加 `-document` 后缀。
- `manifest.json` 的 `format` 为 `markdowntopdf-markdown-export`，`version` 为 `1`；文件名为 UTF-8（ZIP 会设置 UTF-8 标志）。
- 只包含浏览器里的本地文档，不包含水印、语言、账号等设置。

## 实现

| 文件 | 作用 |
|---|---|
| `web/src/utils/exportDocuments.ts` | 文件名清理与去重、ZIP 与 manifest 生成 |
| `web/src/components/Sidebar.tsx` | 「导出全部 Markdown」按钮、导出/反馈状态和下载 |
| `web/src/i18n/locales/*.json` | 28 语言新增 5 个 `documents.export*` 文案 |
| `web/package.json` / lock | 直接声明 `fflate@0.8.2`（原先仅由 jspdf 间接依赖） |

- ZIP 使用 `fflate`，点击按钮时才 `import('fflate')`；独立 chunk 31.5KB（gzip 12.05KB），首屏不下载，离线预缓存会自动包含它。
- 下载通过 Blob URL 触发；导出期间按钮显示「正在打包…」并禁用，避免重复点击；成功后 1 秒回收 URL。
- 导出逻辑不触碰 `localStorage` 写入路径，因此不改变自动保存/配额错误处理。

## 自动化验证

单元测试：`web/src/utils/exportDocuments.test.ts`

```bash
cd web
./node_modules/.bin/esbuild src/utils/exportDocuments.test.ts --bundle --platform=node --format=esm --outfile=/tmp/exportDocuments.test.mjs
node /tmp/exportDocuments.test.mjs
```

验证文件名清理、重名去重、空标题回退、保留名、ZIP 条目、原文往返与 manifest 字段。

浏览器端：`web/scripts/export-all-check.mjs`

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4178 --strictPort --host 127.0.0.1
node scripts/export-all-check.mjs http://127.0.0.1:4178
```

30 个断言：按钮可用/标题、时间戳 ZIP 下载、条目数量与唯一性、manifest、4 篇正文逐字节一致、重复标题、非法字符、空标题、时间戳元数据、成功反馈、重复导出、导出状态恢复、刚输入未自动保存内容被导出、0 console error。

线上验证：发布 `20261222T044359Z`（`REVISION f6339a9`）后，用同一套 30 断言脚本对 https://markdowntopdf.cn 验证通过，0 console error；测试产生的 1 条 page_view 已清理。

## 边界

- 当前只做导出，不做导入恢复；`manifest.json` 已保留恢复所需的 id、标题与时间。
- 归档在浏览器内存中生成；超大文档（例如大量内嵌图片）需要浏览器可用内存容纳 ZIP。
