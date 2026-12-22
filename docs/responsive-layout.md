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

## 边界

本次覆盖 DevTools 常见的 700–1440px 桌面视口；更窄的手机宽度仍由固定的 256px 侧栏占位，未做移动端侧栏重排。700px 以下未纳入本测试目标。
