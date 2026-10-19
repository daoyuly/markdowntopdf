# PDF 文字水印设置 — 设计规格

**日期：** 2026-10-19  
**状态：** 待实现  
**范围：** Markdown → PDF 导出增加对角平铺文字水印，及对应设置 UI

## 目标

用户可为导出的 PDF 配置对角平铺的文字水印；预览中可单独开关是否显示水印，导出始终按「启用水印」设置绘制（不受预览开关影响）。

## 非目标

- 图片 / Logo 水印
- 服务端渲染；水印设置**不做服务端保存**（不进账号 / API / 数据库）
- 修改既有分页算法（块边界 + 空白行探测）的核心逻辑

## 持久化（本期）

设置仅保存在 **Web 端**：`zustand` + `localStorage`。刷新、关页后仍保留；换浏览器 / 清站点数据会丢失。登录态不影响读写路径。

## 已确认需求

| 项 | 选择 |
|----|------|
| 类型 | 仅文字 |
| 布局 | 对角线重复平铺 |
| 预览 | 可单独关闭预览水印；导出按启用状态打水印 |
| 参数 | 开关、文案、透明度、字号、旋转角、间距 X/Y、颜色、加粗 |

## 方案

采用 **方案 1：PDF 用事后绘制 + 预览用 CSS/SVG 叠层**。

- 正文仍走现有 `html2canvas` → 切片 → `jsPDF.addImage` 管线
- 每页正文贴图完成后，再叠加水印层
- 水印不进入 html2canvas，因此不干扰空白行断页检测

不采用「导出前把水印叠进 DOM / 正文 canvas 再截图」（会污染分页）。导出阶段单独生成**透明水印页图**再叠加是允许的，且仅用于中文与半透明绘制，不参与断页。

## 数据模型

新建 `web/src/stores/watermarkStore.ts`（zustand + `localStorage` 客户端持久化；无服务端同步）。

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `enabled` | `boolean` | `false` | 总开关；关则预览不显示、导出不绘制 |
| `text` | `string` | `机密` | 水印文案 |
| `opacity` | `number` | `0.12` | 写入时钳制到 0.05–0.4 |
| `fontSize` | `number` | `28` | 预览为 CSS px；导出换算到画布/mm |
| `rotate` | `number` | `-30` | 度 |
| `gapX` | `number` | `180` | 水平平铺间距（px 语义） |
| `gapY` | `number` | `140` | 垂直平铺间距（px 语义） |
| `color` | `string` | `#9ca3af` | `#RRGGBB` |
| `bold` | `boolean` | `false` | 是否加粗 |
| `previewVisible` | `boolean` | `true` | 仅控制预览叠层；不影响导出 |

### 行为矩阵

| `enabled` | `previewVisible` | 预览 | 导出 PDF |
|-----------|------------------|------|----------|
| `false` | * | 无 | 无 |
| `true` | `false` | 无 | 有（文案非空时） |
| `true` | `true` | 有 | 有（文案非空时） |

补充：`enabled === true` 且 `text.trim() === ''` 时，导出跳过水印；设置面板可提示「请填写水印文字」。

## UI

### 入口

`EditorHeader` 在「上传」旁增加「水印」按钮。`enabled === true` 时按钮有轻量高亮或指示点。

### 面板

点击打开模态（复用现有 `modal-overlay` / `modal-content`）：

1. 启用水印 → `enabled`
2. 预览中显示 → `previewVisible`（仅 `enabled` 时可用）
3. 文案 → `text`
4. 透明度 / 字号 / 角度 / 间距 X·Y
5. 颜色 → `type="color"` + 可选文本
6. 加粗 → checkbox
7. 重置为默认

关闭面板不丢设置。导出进行中不阻塞打开面板。

### 预览叠层

新建 `WatermarkOverlay`，挂在 `MarkdownPreview` 内容容器上：

- `position: absolute; inset: 0; pointer-events: none; overflow: hidden`
- 仅当 `enabled && previewVisible && text.trim()` 时渲染
- 使用共享布局函数生成的坐标绘制旋转文字网格（DOM spans 或 SVG pattern）

## 导出管线

1. 保持 `generatePDF` 现有分页与切片逻辑不变
2. 从 `watermarkStore` 读取设置（或由调用方传入快照，避免导出中途被改）
3. 每一页 `addImage` 正文后：若应绘制水印，则调用 `drawTiledTextWatermark(pdf, pageSize, settings)`
4. **中文支持：** 用离屏 canvas（浏览器字体）生成一页大小的透明水印图，再 `addImage` 到该页；避免依赖 jsPDF 内置拉丁字体
5. 水印绘制失败时打日志，不阻断正文 PDF 下载

### 共享布局

`web/src/utils/watermarkLayout.ts`：

- 输入：页面宽高、字号、间距、旋转角
- 输出：平铺锚点列表或可绘制的网格描述
- 预览（px）与导出（canvas/mm）共用同一算法，仅单位换算不同

## 文件改动（预期）

| 路径 | 作用 |
|------|------|
| `web/src/stores/watermarkStore.ts` | 状态 + localStorage |
| `web/src/utils/watermarkLayout.ts` | 平铺几何 |
| `web/src/utils/watermarkDraw.ts` | 离屏 canvas / jsPDF 绘制 |
| `web/src/components/WatermarkOverlay.tsx` | 预览叠层 |
| `web/src/components/WatermarkSettingsModal.tsx` | 设置面板 |
| `web/src/components/EditorHeader.tsx` | 入口按钮 |
| `web/src/components/MarkdownPreview.tsx` | 挂载叠层 |
| `web/src/utils/pdfGenerator.tsx` | 每页叠水印 |
| `web/src/utils/watermarkLayout.test.ts` | 布局单测 |

## 测试要点

1. **布局单测：** 给定宽高与间距，锚点数量与范围合理；间距增大则点数减少
2. **行为：** `enabled` / `previewVisible` 组合符合行为矩阵
3. **导出回归：** 启用水印后，分页仍不横切标题（水印不得进入 html2canvas）
4. **空文案：** 启用但文案为空 → PDF 无水印、不抛错
5. **中文：** 默认「机密」在导出 PDF 中可见可读

## 成功标准

- 用户可在面板配置完整参数，刷新后设置仍在
- 预览开关只影响预览，不影响导出是否打水印
- 导出 PDF 每页可见对角平铺半透明文字水印
- 既有分页修复不回退
