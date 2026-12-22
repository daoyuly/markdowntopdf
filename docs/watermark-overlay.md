# 预览水印覆盖长文档

日期：2026-12-22

## 问题

`WatermarkOverlay` 原先在预览容器里放了一个固定 `900×1400` 的绝对定位层，平铺锚点也只按这 1400px 计算。短文档看不出问题，但长文档往下滚动后，超出 1400px 的页面区域没有水印，表现为「只有当前屏幕有，下一屏就没有了」。

PDF 导出的水印是逐页绘制的，不受这个预览层的问题影响。

## 修复

- 去掉固定的 `900×1400` 内层；外层覆盖层用 `absolute inset-0` 占满整个预览内容容器。
- 通过 `ResizeObserver` 读取覆盖层的实际 `clientWidth/clientHeight`，按真实尺寸调用 `computeTiledAnchors` 生成平铺锚点。内容变长、图片加载或窗口/预览宽度变化后都会重新测量，因此水印覆盖到最后一屏。
- 仍只在 `enabled && previewVisible && text.trim()` 时渲染；`pointer-events-none`、`aria-hidden` 与 z-index 保持不变。新增 `data-watermark-overlay` 作为自动化测试定位属性。
- 文字版 PDF（dompdf.js 每页水印）和图片回退版 PDF（逐页 canvas 合成）的水印代码未改动。

## 验证

- 新增 `web/scripts/watermark-overlay-check.mjs`（10 断言，真实 Chrome CDP）：先写入 60 节长文并开启预览水印，验证首屏可见、覆盖层高度等于整篇内容高度、锚点越过旧的 1400px 固定层；然后滚动到文档底部，确认仍能在当前屏幕内看到「机密水印」，0 console error。
- 既有 `watermarkLayout.test.ts`、`watermarkStore.test.ts`、`editor-experience-check.mjs` 通过；`tsc --noEmit`、`npm run build` 通过。
