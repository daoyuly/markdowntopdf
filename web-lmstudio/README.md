# web-lmstudio

**Chrome 里的本地 AI 工作室。** 把 LM Studio 的模型管理、本地对话与提示词工作台，
放进浏览器最擅长的位置。

> 这是一份「基于 Chrome 浏览器的 LM Studio」产品与架构设计，也是可运行界面：
> 一个高保真可交互工作台、一个可加载的 Chrome MV3 壳、配套产品 / 技术文档，
> 以及与 Markdown 编辑器互通的文本协同。独立设计提案，不是 LM Studio 官方产品。
> 真实推理当前可通过「模型库 → LM Studio 本地服务」接入；WebGPU 模型目录/加载仍是设计演示。

![web-lmstudio Studio](docs/screenshots/01-studio-chat.png)

---

## 先看三分钟

| 想了解 | 打开 |
|---|---|
| 产品主张、用户、信息架构、MVP 与指标 | [产品设计](docs/product-design.md) |
| 进程模型、运行时适配器、存储、权限、安全与失败矩阵 | [技术设计](docs/technical-design.md) |
| 一张可以切浅/深色、导出 PNG / SVG 的系统架构图 | [architecture.html](docs/architecture.html) |
| 可运行工作台（需先启动） | `npm run dev` → <http://127.0.0.1:4318/> |
| 与编辑器协同的实现、协议与验证 | [`../docs/web-lmstudio-integration.md`](../docs/web-lmstudio-integration.md) |
| 自动化验证记录 | [verification.md](docs/verification.md) · [verification.json](docs/verification.json) |

**一句话：** 模型下载一次，对话留在本机；打开 Chrome 侧边栏，它就知道你正在看哪一页。

**设计的三条信念**

1. Chrome 就是运行时：WebGPU（WebLLM）+ Chrome 内置 AI + 可选本地服务，共用一套
   `RuntimeAdapter` 与同一个工作台。
2. 上下文比模型大小更稀缺：侧边栏读取当前页选区与正文，用户点一下才会读取，
   上下文卡始终可见、可移除。
3. 本地是可见的产品表面：设备能力、模型大小、显存估算、首字延迟、上下文占用、
   数据去了哪里，都在界面上。

**这个设计特别在意的几个取舍**

- 推理不在随时会休眠的 Service Worker 里，而在 `offscreen document` 的 dedicated
  worker 中；UI 线程始终流畅。
- 不把目标做成「支持任意 GGUF」：MVP 只收精选、固定 revision、有 SHA-256 的
  MLC 权重，保证可验证、可加载、可审核。
- Chrome 扩展不能监听端口，所以 OpenAI 兼容网关明确标为「设计预览」，V1 通过
  `web-lmstudio-bridge` + Native Messaging 实现。
- 默认无账号、无遥测；唯一的网络请求是第一次下载模型权重（以及你主动配置的本地服务）。

进一步：见[产品设计 §3 定位](docs/product-design.md)与
[技术设计 §1 关键取舍](docs/technical-design.md)。

---

## 可运行工作台

工作台是一个 React + Vite 应用，包含 **Studio 完整工作台**、**Chrome Side Panel** 与
**三步 Onboarding**。可以用鼠标与键盘真实交互。

```bash
cd web-lmstudio
npm install
npm run dev
# 打开 http://127.0.0.1:4318/
```

（本机 Chrome 159 里已完成验证；`npm run verify` 会自动启动静态服务器跑 23 项 UI
检查和 7 项扩展壳检查。）

### 值得走一遍的路径

1. **首屏** → 默认的「会议纪要 → 行动项」对话；右侧开关「检查器」，拖动采样参数，
   编辑系统提示词。
2. **新建对话** → 空状态三个 starter。发一句「用 TypeScript 写一个 fetchWithRetry…」
   看流式 Markdown、代码高亮与统计；中途点停止，再点重新生成。
3. **模型库** → 查看真实的 WebGPU / Storage / Prompt API 探测结果；筛「已安装」；
   下载并加载 Gemma 2 2B；再切回对话看模型已切换；下载中可取消。
4. **提示词** → 用「会议 → 行动项」模板新建对话（自动填入草稿）；新建自己的提示词。
5. **开发者** → 看参数、运行日志、OpenAI 兼容网关的设计预览；明确写着「未启用」。
6. **设置** → 浅 / 深 / 跟随系统、导出全部数据、清空对话、重置原型、重新看引导。
7. **使用引导**（`#/onboarding`）→ 能力检测 → 选模型 → 下载并加载 → 进入工作台。
8. **侧边栏** → 打开 <http://127.0.0.1:4318/sidepanel.html>，试「总结本页 / 解释这段 /
   翻译」，移除上下文，打开新建对话。
9. 窄窗口（如 390px）→ 侧栏变抽屉、单列布局不横向溢出。

### 路线速查

| 界面 | 地址（开发服务器） | 设计文档 |
|---|---|---|
| Studio 对话 | `/` 或 `/#/chat` | [产品设计 §6.1](docs/product-design.md) |
| 模型库 | `/#/models` | [产品设计 §6.2](docs/product-design.md) |
| 提示词 | `/#/prompts` | [产品设计 §6.3](docs/product-design.md) |
| 开发者 | `/#/developer` | [产品设计 §6.4](docs/product-design.md) |
| Onboarding | `/#/onboarding` | [产品设计 §4](docs/product-design.md) |
| Side Panel | `/sidepanel.html`（`?embedded=1` 去掉预览外框） | [产品设计 §6.5](docs/product-design.md) |

### 真实 vs 模拟

| 真实运行 | 演示模拟 |
|---|---|
| `navigator.gpu.requestAdapter()` 及 limits、storage.estimate、Prompt API availability | 未启用本地服务时的对话回复（预置文本与关键词匹配） |
| 所有界面交互：流式呈现、停止 / 重新生成、下载 / 加载状态机、取消、提示词、主题、设置 | WebGPU 模型的下载进度与加载进度（真实状态机，假计时） |
| localStorage 持久化（原型层） | 模型速度、token 数与适配度是演示数据（编辑器协同的演示引擎会标注） |
| 「LM Studio 本地服务」：`GET /models`、选模型、`POST /chat/completions` SSE 流式、停止、首字 / tok/s | 页面上下文与「当前页」摘要是静态示例 |
| 编辑器文本协同：BroadcastChannel 选区/全文、真实写回/替换/插入、冲突回退 | 「Chrome 内置 AI」只有真实 availability 探测，没有对话接入 |
| Chrome MV3 壳：side panel、命令、工具栏入口；`chrome.sidePanel.setPanelBehavior` 等 | WebGPU 模型加载（WebLLM + offscreen）仍是设计路线，尚未接入 |

界面的 `BETA` 标记、首屏底部说明与「关于这个原型」弹窗都说明了哪些是演示。真实接入的
本地服务路径与文本协同见 [`../docs/web-lmstudio-integration.md`](../docs/web-lmstudio-integration.md)。
真实的 WebLLM + offscreen + IndexedDB 路线见[技术设计 §3–§5](docs/technical-design.md)。

### Beta 发布范围

默认 Beta 界面隐藏了 WebGPU 模型目录与下载/加载按钮（模型库显示「暂未开放」说明），
未连接本地服务时对话顶部出现 BETA 提示；设备探测与「LM Studio 本地服务」不受影响。
若要查看完整设计演示，在 URL 加 `?mode=design`，或执行
`localStorage.setItem('web-lmstudio.design-preview', '1')` 后刷新。
原 UI 设计原型测试与设计截图脚本会显式启用这个标志；编辑器协同 E2E 则走默认 Beta。

### 与 Markdown 编辑器的文本协同（新增）

在主站编辑器的视图栏点「用 web-lmstudio 协同」：有选区时把选区，没有选区时把全文，
带到一个新标签页的 web-lmstudio。顶部显示 `EDITOR CONTEXT` 卡，可点润色/更简洁/
提炼要点/续写/译成英文；回答下面有「替换选区/全文」「插入到编辑器」，写回走
CodeMirror 事务并保留撤销。启用本地服务后，这些动作由真实模型流式生成。
实现、消息协议、冲突回退与 10 条 E2E 断言见
[`../docs/web-lmstudio-integration.md`](../docs/web-lmstudio-integration.md)。

---

## Chrome MV3 原型壳

`extension/` 是一个可以加载到 Chrome 的 Manifest V3 壳，把同一套界面接到真正的
Chrome 边栏入口与标签页入口。它不包含模型推理。

```bash
npm install
npm run build:web         # 构建并同步到 web/public/web-lmstudio（供 Markdown 编辑器打开）
npm run build:extension   # 构建 dist 并复制到 extension/app
```

1. 打开 `chrome://extensions`，启用「开发者模式」。
2. 「加载已解压的扩展程序」，选择 `web-lmstudio/extension/`。
3. 点击工具栏的 web-lmstudio 图标 → 侧边栏打开同一个界面。
4. 按 `⌘⇧L` / `Ctrl+Shift+L` 或点击侧边栏右上角按钮 → 打开完整工作台。

扩展壳的验证环境是 Chrome for Testing（Playwright Chromium）：7 项检查通过，
包括 service worker 注册、`openPanelOnActionClick`、快捷键命令、`chrome-extension://`
页面加载与侧边栏 400px full-bleed。详见 [verification.md](docs/verification.md)。

> 原型的 manifest 只申请 `sidePanel`、`storage` 与可选的 localhost host permission。
> 生产构建需要的 `offscreen`、`activeTab`、`scripting`、`unlimitedStorage` 与模型
> CDN 权限在技术设计 §6 里逐条论证；它们没有提前塞进原型壳。

---

## 截图

| | |
|---|---|
| ![Model library](docs/screenshots/02-models.png) **模型库：**真实的设备探测 + 模拟的模型状态机 | ![Onboarding](docs/screenshots/05-onboarding-check.png) **Onboarding：**三步，设备能力来自真实浏览器 API |
| ![Prompt library](docs/screenshots/03-prompt-library.png) **提示词：**内置模板 + 自定义 | ![Developer](docs/screenshots/04-developer.png) **开发者：**参数、运行日志与本地网关设计预览 |
| ![Side panel](docs/screenshots/10-sidepanel.png) **Side Panel：**对当前页的选区提问 | ![Dark studio](docs/screenshots/11-dark-studio.png) **深色主题** |

还有：[模型详情](docs/screenshots/13-model-detail.png) ·
[设置](docs/screenshots/14-settings.png) ·
[模型库其它运行时](docs/screenshots/02b-models-runtimes.png) ·
[引导选模型](docs/screenshots/06-onboarding-choose.png) ·
[移动端](docs/screenshots/12-mobile-studio.png) ·
[完整架构图](docs/screenshots/15-architecture.png)。

---

## 设计说明

- **目标形态：** Chrome 138+ 桌面端 MV3 扩展（Windows / macOS / ChromeOS），
  以 Chrome Side Panel、完整 Studio 标签页与 Onboarding 为三个入口。
- **三个运行时：** WebGPU / WebLLM（主力）、Chrome 内置 AI / Prompt API（Chrome 托管，
  不用自己挑权重）、LM Studio 或 Ollama 的 OpenAI 兼容本地服务（可选连接）。
- **状态诚实：** 没有 WebGPU 不是死路；上下文超限不静默截断；没有已加载模型时
  先加载再发送；Chrome 内置 AI 是否可用完全由 `availability()` 决定。
- **权限最小化：** 不申请 `<all_urls>`、`tabs`、`history`、`cookies`；页面上下文
  只使用 activeTab + 用户手势；模型输出按 Markdown 文本渲染，不执行 HTML 或工具。
- **本地数据：** 原型用 localStorage；生产目标是 IndexedDB + Cache Storage / OPFS +
  `chrome.storage.session`（API Key 默认不落盘）。详见技术设计 §5。

### 目录

```
web-lmstudio/
├── README.md
├── package.json
├── index.html · sidepanel.html
├── src/                     React + TypeScript 交互原型
│   ├── App.tsx · store.tsx  Studio 外壳与状态机（对话、模型、提示词、设置）
│   ├── views/               Chat / Models / Prompts / Developer / Onboarding
│   ├── components/          Sidebar, TopBar, Inspector, Markdown, Modal, Controls…
│   ├── lib/                 probe.ts（真实设备探测）、reply.ts（演示回复）、format.ts
│   └── styles/              base + studio + onboarding + sidepanel
├── extension/               Chrome MV3 原型壳（manifest、background、icons、app）
├── docs/
│   ├── product-design.md    产品设计
│   ├── technical-design.md  技术设计
│   ├── architecture.html    Archify 架构图（可主题切换、可导出）
│   ├── verification.md      本轮验证记录
│   ├── verification.json / extension-verification.json
│   └── screenshots/         最终截图
├── scripts/
│   ├── verify-ui.mjs        23 项 UI 自动化检查（Playwright + Chrome）
│   ├── verify-extension.mjs 7 项 MV3 壳检查（Chrome for Testing）
│   ├── capture-screenshots.mjs
│   └── sync-extension.mjs
└── dist/ · extension/app/   构建产物（可重新生成）
```

### 重新验证

```bash
npm run verify
# = npm run build && verify-ui.mjs && verify-extension.mjs
```

UI 检查需要本机有 Chrome；MV3 壳检查需要 Playwright 的 Chromium for Testing
（脚本会自动在 Playwright 缓存里找；没有就跳过并告诉你，不判失败）。
`npm run verify` 不会修改你的 Chrome 配置；两个脚本都使用临时 context / profile。

---

## 参考 / 声明

- 官方能力文档（Side Panel、offscreen、Prompt API、WebGPU、activeTab、Native Messaging、
  MV3 远程代码）与 WebLLM、LM Studio API 的链接见两篇设计文档末尾的 Sources。
- 本项目是独立的设计与原型；不包含 LM Studio 的代码、商标授权或官方背书。
- 文中演示的模型名、大小、速度和许可是原型数据；生产接入时以 WebLLM prebuilt
  配置和各模型的实际许可为准。
