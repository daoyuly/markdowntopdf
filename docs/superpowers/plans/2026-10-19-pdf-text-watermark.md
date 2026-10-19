# PDF 文字水印 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 Markdown→PDF 增加对角平铺文字水印设置（Web 端 localStorage），预览可关、导出按启用状态打水印。

**Architecture:** zustand 存设置；预览用 CSS 叠层；PDF 在每页正文 `addImage` 之后用离屏 canvas 生成透明水印页图再叠加，不进入 html2canvas，不断页。

**Tech Stack:** React 18、zustand、jsPDF、html2canvas、TypeScript、Tailwind、tsx 跑单测

## Global Constraints

- 仅文字水印；对角平铺
- 设置只存 `localStorage`，无服务端同步
- 不改分页核心算法；水印不得进入正文 html2canvas
- `opacity` 写入钳制 0.05–0.4；空文案跳过绘制

---

## File Structure

| 文件 | 职责 |
|------|------|
| `web/src/stores/watermarkStore.ts` | 设置状态 + localStorage |
| `web/src/utils/watermarkLayout.ts` | 平铺锚点几何 |
| `web/src/utils/watermarkLayout.test.ts` | 布局单测 |
| `web/src/utils/watermarkDraw.ts` | 离屏 canvas → jsPDF |
| `web/src/components/WatermarkOverlay.tsx` | 预览叠层 |
| `web/src/components/WatermarkSettingsModal.tsx` | 设置模态 |
| `web/src/components/EditorHeader.tsx` | 入口按钮 |
| `web/src/components/MarkdownPreview.tsx` | 挂载叠层 |
| `web/src/utils/pdfGenerator.tsx` | 每页叠水印 |

---

### Task 1: watermarkLayout + 单测

**Files:**
- Create: `web/src/utils/watermarkLayout.ts`
- Test: `web/src/utils/watermarkLayout.test.ts`

**Interfaces:**
- Produces: `computeTiledAnchors(width, height, gapX, gapY): { x: number; y: number }[]`
- Produces: `shouldDrawWatermark(enabled: boolean, text: string): boolean`

- [ ] **Step 1: Write failing test**

```typescript
import assert from 'node:assert/strict'
import { computeTiledAnchors, shouldDrawWatermark } from './watermarkLayout'

{
  const a = computeTiledAnchors(800, 600, 200, 150)
  assert.ok(a.length >= 4)
  assert.ok(a.every((p) => p.x >= -200 && p.x <= 800 + 200))
}

{
  const sparse = computeTiledAnchors(800, 600, 400, 300)
  const dense = computeTiledAnchors(800, 600, 100, 100)
  assert.ok(dense.length > sparse.length)
}

assert.equal(shouldDrawWatermark(true, '机密'), true)
assert.equal(shouldDrawWatermark(true, '  '), false)
assert.equal(shouldDrawWatermark(false, '机密'), false)

console.log('watermarkLayout tests passed')
```

- [ ] **Step 2: Run test — expect FAIL (module missing)**

```bash
cd web && npx tsx src/utils/watermarkLayout.test.ts
```

- [ ] **Step 3: Implement layout**

```typescript
export type Anchor = { x: number; y: number }

/** Grid anchors covering [0,width]x[0,height] with one-cell padding for rotation. */
export function computeTiledAnchors(
  width: number,
  height: number,
  gapX: number,
  gapY: number
): Anchor[] {
  const gx = Math.max(40, gapX)
  const gy = Math.max(40, gapY)
  const anchors: Anchor[] = []
  for (let y = -gy; y <= height + gy; y += gy) {
    for (let x = -gx; x <= width + gx; x += gx) {
      anchors.push({ x, y })
    }
  }
  return anchors
}

export function shouldDrawWatermark(enabled: boolean, text: string): boolean {
  return enabled && text.trim().length > 0
}
```

- [ ] **Step 4: Run test — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add web/src/utils/watermarkLayout.ts web/src/utils/watermarkLayout.test.ts
git commit -m "feat: add watermark tile layout helpers"
```

---

### Task 2: watermarkStore (localStorage)

**Files:**
- Create: `web/src/stores/watermarkStore.ts`

**Interfaces:**
- Produces: `WatermarkSettings` type + `DEFAULT_WATERMARK_SETTINGS`
- Produces: `useWatermarkStore` with setters + `resetToDefaults` + `getSnapshot()`

- [ ] **Step 1: Implement store**

```typescript
import { create } from 'zustand'

export interface WatermarkSettings {
  enabled: boolean
  text: string
  opacity: number
  fontSize: number
  rotate: number
  gapX: number
  gapY: number
  color: string
  bold: boolean
  previewVisible: boolean
}

export const DEFAULT_WATERMARK_SETTINGS: WatermarkSettings = {
  enabled: false,
  text: '机密',
  opacity: 0.12,
  fontSize: 28,
  rotate: -30,
  gapX: 180,
  gapY: 140,
  color: '#9ca3af',
  bold: false,
  previewVisible: true,
}

const STORAGE_KEY = 'mdp_watermark_settings'

const clampOpacity = (n: number) => Math.min(0.4, Math.max(0.05, n))

const load = (): WatermarkSettings => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_WATERMARK_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<WatermarkSettings>
    return {
      ...DEFAULT_WATERMARK_SETTINGS,
      ...parsed,
      opacity: clampOpacity(Number(parsed.opacity ?? DEFAULT_WATERMARK_SETTINGS.opacity)),
    }
  } catch {
    return { ...DEFAULT_WATERMARK_SETTINGS }
  }
}

interface WatermarkState extends WatermarkSettings {
  setEnabled: (v: boolean) => void
  setText: (v: string) => void
  setOpacity: (v: number) => void
  setFontSize: (v: number) => void
  setRotate: (v: number) => void
  setGapX: (v: number) => void
  setGapY: (v: number) => void
  setColor: (v: string) => void
  setBold: (v: boolean) => void
  setPreviewVisible: (v: boolean) => void
  resetToDefaults: () => void
  getSnapshot: () => WatermarkSettings
}

const persist = (state: WatermarkSettings) => {
  const { enabled, text, opacity, fontSize, rotate, gapX, gapY, color, bold, previewVisible } = state
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ enabled, text, opacity, fontSize, rotate, gapX, gapY, color, bold, previewVisible })
  )
}

const pickSettings = (s: WatermarkState): WatermarkSettings => ({
  enabled: s.enabled,
  text: s.text,
  opacity: s.opacity,
  fontSize: s.fontSize,
  rotate: s.rotate,
  gapX: s.gapX,
  gapY: s.gapY,
  color: s.color,
  bold: s.bold,
  previewVisible: s.previewVisible,
})

export const useWatermarkStore = create<WatermarkState>((set, get) => ({
  ...load(),
  setEnabled: (enabled) => set((s) => { const n = { ...pickSettings(s), enabled }; persist(n); return n }),
  setText: (text) => set((s) => { const n = { ...pickSettings(s), text }; persist(n); return n }),
  setOpacity: (opacity) => set((s) => { const n = { ...pickSettings(s), opacity: clampOpacity(opacity) }; persist(n); return n }),
  setFontSize: (fontSize) => set((s) => { const n = { ...pickSettings(s), fontSize }; persist(n); return n }),
  setRotate: (rotate) => set((s) => { const n = { ...pickSettings(s), rotate }; persist(n); return n }),
  setGapX: (gapX) => set((s) => { const n = { ...pickSettings(s), gapX }; persist(n); return n }),
  setGapY: (gapY) => set((s) => { const n = { ...pickSettings(s), gapY }; persist(n); return n }),
  setColor: (color) => set((s) => { const n = { ...pickSettings(s), color }; persist(n); return n }),
  setBold: (bold) => set((s) => { const n = { ...pickSettings(s), bold }; persist(n); return n }),
  setPreviewVisible: (previewVisible) => set((s) => { const n = { ...pickSettings(s), previewVisible }; persist(n); return n }),
  resetToDefaults: () => { const n = { ...DEFAULT_WATERMARK_SETTINGS }; persist(n); set(n) },
  getSnapshot: () => pickSettings(get()),
}))
```

- [ ] **Step 2: Commit**

```bash
git add web/src/stores/watermarkStore.ts
git commit -m "feat: add client-only watermark settings store"
```

---

### Task 3: watermarkDraw (canvas → jsPDF)

**Files:**
- Create: `web/src/utils/watermarkDraw.ts`

**Interfaces:**
- Consumes: `WatermarkSettings`, `computeTiledAnchors`, `shouldDrawWatermark`
- Produces: `drawTiledTextWatermark(pdf: jsPDF, settings: WatermarkSettings): void`

- [ ] **Step 1: Implement**

用离屏 canvas（宽高按 PDF 页 mm→px，scale≈2）按锚点 `fillText`，再 `pdf.addImage(dataUrl, 'PNG', 0, 0, pageWidth, pageHeight)`。失败只 `console.warn`。

关键实现要点：
- `shouldDrawWatermark` 为 false 则 return
- `ctx.globalAlpha = settings.opacity`
- `ctx.font = `${bold ? 'bold ' : ''}${fontSize * scale}px sans-serif``
- `ctx.fillStyle = settings.color`
- 每个锚点 `translate` + `rotate(rotate * π/180)` + `fillText`
- JPEG 正文之上叠 PNG 水印以保留透明度

- [ ] **Step 2: Commit**

```bash
git add web/src/utils/watermarkDraw.ts
git commit -m "feat: draw tiled text watermark onto jsPDF pages"
```

---

### Task 4: WatermarkOverlay + MarkdownPreview

**Files:**
- Create: `web/src/components/WatermarkOverlay.tsx`
- Modify: `web/src/components/MarkdownPreview.tsx`

- [ ] **Step 1: Overlay component** — 读 store；`enabled && previewVisible && text.trim()` 时渲染绝对定位层；用 `computeTiledAnchors` + 旋转 span 网格；`pointer-events-none`

- [ ] **Step 2: Preview wrapper** — 外层 `relative`，内容旁挂 `<WatermarkOverlay />`（叠在滚动内容区域上，可用 sticky 全高或随内容高度）

推荐结构：

```tsx
<div className="h-full overflow-auto p-6 relative">
  <div className="max-w-4xl mx-auto relative">
    <MarkdownDocument ... />
    <WatermarkOverlay />
  </div>
</div>
```

Overlay `absolute inset-0` 覆盖预览文档区域。

- [ ] **Step 3: Commit**

```bash
git add web/src/components/WatermarkOverlay.tsx web/src/components/MarkdownPreview.tsx
git commit -m "feat: show tiled watermark overlay in preview"
```

---

### Task 5: WatermarkSettingsModal + EditorHeader

**Files:**
- Create: `web/src/components/WatermarkSettingsModal.tsx`
- Modify: `web/src/components/EditorHeader.tsx`

- [ ] **Step 1: Modal** — `modal-overlay` / `modal-content`；绑定 store 全部字段；空文案且 enabled 时黄/灰提示「请填写水印文字」；重置按钮

- [ ] **Step 2: Header** — 「上传」旁「水印」按钮；`enabled` 时指示点；`useState` 控制 modal 开闭

- [ ] **Step 3: Commit**

```bash
git add web/src/components/WatermarkSettingsModal.tsx web/src/components/EditorHeader.tsx
git commit -m "feat: add watermark settings modal in editor header"
```

---

### Task 6: Wire pdfGenerator

**Files:**
- Modify: `web/src/utils/pdfGenerator.tsx`

- [ ] **Step 1:** 在循环开始前 `const watermark = useWatermarkStore.getState().getSnapshot()`
- [ ] **Step 2:** 每页 `addImage` 正文后 `try { drawTiledTextWatermark(pdf, watermark) } catch (e) { console.warn(e) }`
- [ ] **Step 3: Manual check** — 启用水印导出，确认分页无横切且每页有「机密」
- [ ] **Step 4: Commit**

```bash
git add web/src/utils/pdfGenerator.tsx
git commit -m "feat: apply tiled watermark on each exported PDF page"
```

---

### Task 7: Spec status + smoke

- [ ] 将 design spec 状态改为「已实现」
- [ ] 跑 `npx tsx src/utils/watermarkLayout.test.ts` 与既有 `pdfPagination.test.ts`
- [ ] Commit docs 状态更新

---

## Spec coverage check

| Spec 项 | Task |
|---------|------|
| localStorage only | T2 |
| 完整参数 | T2, T5 |
| 行为矩阵 preview/export | T4, T6 |
| 对角平铺 | T1, T3, T4 |
| 中文 canvas | T3 |
| 不断页 | T6（事后绘制） |
| 空文案跳过 | T1 `shouldDrawWatermark`, T3 |
| 设置 UI | T5 |
