# web-lmstudio — 验证记录

验证时间：2026-12-22（Asia/Shanghai）  
环境：macOS · Apple M4 Pro / 24 GB · Chrome 159.0.8154.113 · Playwright Chrome for Testing 151.0.7922.34

复现：

```bash
cd web-lmstudio
npm run verify                      # 构建 + 23 项 UI 检查 + 7 项扩展壳检查
node scripts/capture-screenshots.mjs   # 重新生成 docs/screenshots（需要 Chrome）
```

机器可读结果：[verification.json](./verification.json) ·
[extension-verification.json](./extension-verification.json)。

---

## 1. 本轮结果

| 套件 | 通过 | 说明 |
|---|---:|---|
| UI / 交互（`scripts/verify-ui.mjs`） | **23 / 23** | 静态 dist 服务器 + 真实 Chrome（headless，`--enable-unsafe-webgpu`）；1440×1000 与 390×844 |
| Chrome MV3 壳（`scripts/verify-extension.mjs`） | **7 / 7** | 由 Chrome for Testing 通过 `--load-extension` 加载 `extension/`；service worker 与 `chrome-extension://` 页面 |
| 视觉截图 | 18 张 | 见 [`screenshots/`](./screenshots)；脚本用独立 context 从种子状态生成；16–17 为编辑器协同新增 |
| 编辑器协同 E2E | **10 / 10** | `web-lmstudio/scripts/verify-editor-collab.mjs`，含 mock 本地 OpenAI 服务；见 [`../../docs/web-lmstudio-integration.md`](../../docs/web-lmstudio-integration.md) |

本轮真实探测到的设备状态：WebGPU **可用**（`apple · metal-3`，图形缓冲上限 4.0 GB，
存储配额 10.0 GB）；Chrome 内置 AI 在这台无头环境里返回 **这台设备暂不支持**。
这与界面一致，也说明探测不是固定写死的。普通 Chrome 的 WebGPU / 内置 AI 值会随
设备与浏览器变化。

### UI 检查逐项

| # | 检查 | 结果 |
|---:|---|---|
| 1 | 默认会话、聊天界面、检查器、侧栏渲染；无横向溢出 | PASS |
| 2 | 模型库的探测完成；5 个模型行、2 个运行时卡 | PASS |
| 3 | 模型详情弹窗打开 / 关闭 | PASS |
| 4 | 提示词与开发者视图渲染 | PASS |
| 5 | 新建对话显示 3 个 starter；标题为「新对话」 | PASS |
| 6 | 发送 TypeScript 请求 → 流式回复 → 代码块 / token / tok/s；输入框清空 | PASS |
| 7 | 停止生成保留部分文本；重新生成完成；消息数正确 | PASS |
| 8 | 页面刷新后对话与标题仍在（持久化） | PASS |
| 9 | 模型切换器列出已安装模型，可关闭 | PASS |
| 10 | 模型库分段筛选：全部 5 / 已安装 2 / 待下载 3 | PASS |
| 11 | 下载 Gemma 2 2B → 校验 → 加载 → 成为当前模型 → 对话头同步 | PASS |
| 12 | 下载 Qwen2.5 3B 时取消 → 回到「下载」按钮 | PASS |
| 13 | 「使用模板」新建对话并预填草稿 | PASS |
| 14 | 新建提示词：弹窗 → 7 个模板 → 新卡片出现 | PASS |
| 15 | 设置：切深色 → 刷新后仍是深色 → 清空对话（二次确认）→ 仅 1 段空对话 | PASS |
| 16 | Onboarding：4 条真实探测行；2 个模型选项；选择 3B | PASS |
| 17 | Onboarding：下载 + 加载模拟 → 「模型已就绪」→ 进入空对话，模型为 3B | PASS |
| 18 | 侧边栏：页面上下文卡、示例对话、3 个快速动作 | PASS |
| 19 | 侧边栏：点「解释这段」→ 流式回答完成，消息数正确 | PASS |
| 20 | 侧边栏：新建对话出空态；移除上下文出现恢复入口 | PASS |
| 21 | 移动端：390px 无横向溢出；抽屉导航到模型库后仍无溢出 | PASS |
| 22 | 移动端：Onboarding 无横向溢出 | PASS |
| 23 | 键盘 `N` 新建对话；顶栏主题切换生效 | PASS |

### 扩展壳检查逐项

| # | 检查 | 结果 |
|---:|---|---|
| 1 | `manifest.json` 为 MV3，`side_panel.default_path` 指向已构建页面 | PASS |
| 2 | service worker 注册并能取得扩展 ID | PASS |
| 3 | 运行中的 manifest 版本 / 名称正确 | PASS |
| 4 | `chrome.sidePanel.getPanelBehavior()` → `openPanelOnActionClick: true` | PASS |
| 5 | `chrome.commands.getAll()` 包含 `open-studio` | PASS |
| 6 | `chrome-extension://…/app/index.html` 渲染完整 Studio（含字体、初始会话） | PASS |
| 7 | `chrome-extension://…/app/sidepanel.html` 在 400×900 视口下 full-bleed，上下文卡存在 | PASS |

> Headless 的**品牌版** Chrome 159 不会通过 `--load-extension` 加载命令行扩展（
> 该启动方式受品牌版限制）；因此扩展壳自动化改用 Playwright 缓存的 Chrome for
> Testing 151。开发者在普通 Chrome 上通过 `chrome://extensions` 手动 Load unpacked
> 是产品路径；本轮没有自动化点击系统工具栏的浏览器原生 UI。

---

## 2. 视觉检查

18 张截图全部来自真实运行的界面，不是设计稿拼贴：

- 对话主屏：[01-studio-chat.png](./screenshots/01-studio-chat.png)
- 模型库（上 / 下）：[02-models.png](./screenshots/02-models.png) /
  [02b-models-runtimes.png](./screenshots/02b-models-runtimes.png)
- 提示词 / 开发者：[03-prompt-library.png](./screenshots/03-prompt-library.png) /
  [04-developer.png](./screenshots/04-developer.png)
- 引导：[检查设备](./screenshots/05-onboarding-check.png) →
  [选模型](./screenshots/06-onboarding-choose.png) →
  [待下载](./screenshots/07-onboarding-ready-to-download.png) →
  [下载中](./screenshots/08-onboarding-downloading.png) →
  [就绪](./screenshots/09-onboarding-ready.png)
- 侧边栏：[10-sidepanel.png](./screenshots/10-sidepanel.png)
- 深色主屏 / 移动端：[11-dark-studio.png](./screenshots/11-dark-studio.png) /
  [12-mobile-studio.png](./screenshots/12-mobile-studio.png)
- 模型详情 / 设置：[13-model-detail.png](./screenshots/13-model-detail.png) /
  [14-settings.png](./screenshots/14-settings.png)
- 完整架构图：[15-architecture.png](./screenshots/15-architecture.png)（同时提供
  [可交互 HTML](./architecture.html)，带主题切换和导出 PNG/JPEG/WebP/SVG）。
- 编辑器协同：[16-editor-entry.png](./screenshots/16-editor-entry.png) /
  [17-editor-collaboration.png](./screenshots/17-editor-collaboration.png)。

截图生成脚本见 [`../scripts/capture-screenshots.mjs`](../scripts/capture-screenshots.mjs)。
它用独立 browser context 保证每张图都是种子状态；WebGPU / 存储 / Prompt API 数值为
本轮机器的真实探测值。

---

## 3. 发现并修复的问题

这些是在浏览器中实际验证时发现并已修复的：

1. **Markdown 代码块白底不可读。** `.md code` 的行内代码底色覆盖了 Syntax Highlight
   输出中每个 `<code>` 的背景，导致高亮块变成白色条纹。已在基础样式中为
   `.md .code-block code` 还原透明背景（`src/styles/base.css`），并截图为证。
2. **助手字标的「l.」竖排。** `display:grid` 把文本节点与 `<span>.</span>` 排成两个
   网格项；改为 flex 单行居中后恢复品牌字标（`src/styles/studio.css`）。
3. **Onboarding 步数标签被水印遮住。** 大号「01」水印的 `z-index` 盖住了
   `SETUP / 01 OF 03`；给标签加 `position:relative; z-index:2` 并降低水印层级。
4. **改变主题后立刻刷新会丢。** 持久化的 180ms debounce 在快速刷新时来不及写入；
   增加 `pagehide` / `visibilitychange: hidden` 时同步 flush（`src/store.tsx`）。
5. **设置页检查器里的许可显示被截断成第一词。** 改为显示完整许可并允许省略提示。
6. **测试本身等待不足。** 主题切换是 React effect 更新，测试改为等待 DOM 的
   `data-theme` 变化，而不是立即断言（非产品问题，但避免了 flaky test）。

---

## 4. 本轮**没有**验证的

- **WebGPU 浏览器内模型推理**：WebLLM 打包、offscreen 生命周期与 OOM 恢复仍在设计中，
  未接入。**LM Studio 本地服务路径**已经用本地 mock OpenAI SSE 服务验证了真实请求、
  流式回复与写回；但未接真实 LM Studio 进程或评估真实输出质量。
- **WebGPU 模型下载 / 完整性校验 / 配额耗尽 / 存储逐出**：只有状态机模拟。
- **多标签页冲突与文档切换**：协议与回退逻辑已实现、E2E 覆盖了正常路径与选区/全文切换；
  多个编辑器同时打开的冲突路径在代码中隔离但未逐一真机测试。
- **activeTab 读取真实页面**：侧边栏的页面内容是静态示例；权限行为需在扩展里用
  真实标签页和 `chrome.scripting.executeScript` 验证。
- **Chrome 内置 AI 真会话**：本轮环境返回 unavailable；适配器对话未实现。
- **真实 LM Studio 进程**：本轮用 mock 覆盖了 `/models`、`/chat/completions` SSE、
  模型选择与错误处理；真实 LM Studio 的默认 CORS 配置和真实 LLM 输出质量尚未实测。
- **Chrome 138 / ChromeOS / Windows / Linux 兼容矩阵**：只在本机 macOS + Chrome 159
  （及 Chrome for Testing 151）验证；版本差异可能在真实实现中产生。
- **Chrome Web Store 审核 / 权限授予 / 原生 toolbar 操作**：未提交、未自动化。
- **无障碍**的屏幕阅读器实机验证：已遵循语义 / 键盘 / reduced-motion，但没有做
  VoiceOver 人工全流程。
- **编辑器应用后的撤销**：写入走 CodeMirror transaction（保留撤销栈的理论基础），
  但 E2E 没有发 Cmd/Ctrl+Z 来断言这一点。
- **性能预算**：未跑真实模型的时延、帧率、内存峰值；设计中的数值是待验证的目标。

---

## 5. 复现说明

- `scripts/verify-ui.mjs` 自己起一个静态服务器（随机端口）并从 `dist/` 读取文件；
  需要先 `npm run build`（`npm run verify` 已包含）。使用本机安装的 Chrome：
  `chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=WebGPU'] })`。
- `scripts/verify-extension.mjs` 找 Playwright 缓存的 Chromium for Testing；可通过
  `WEB-LMSTUDIO_CHROMIUM_PATH` 指定路径。它使用 `mkdtemp` 创建临时 profile，用后即删
  除（不会碰你的 Chrome profile）。没有可用的 Chrome for Testing 时打印 SKIPPED，
  不会伪报通过。
- `scripts/capture-screenshots.mjs` 只读取 `dist/`；修改源码后先 `npm run build`。
- 扩展壳的 `extension/app/` 是 `npm run build:extension` 的产物；公开的
  `extension/app/*.html` 引用的是本地的 hashed assets，不依赖外网。
