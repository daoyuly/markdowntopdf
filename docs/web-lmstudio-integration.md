# web-lmstudio 与 Markdown 编辑器文本协同

日期：2026-12-22 · 状态：Beta 已上线（release `20261222T074056Z`，REVISION `3a0b701`）

线上入口：https://markdowntopdf.cn/web-lmstudio/index.html

![编辑器里的 web-lmstudio 协同入口](../web-lmstudio/docs/screenshots/16-editor-entry.png)

![web-lmstudio 的编辑器上下文卡、快捷动作与写回按钮](../web-lmstudio/docs/screenshots/17-editor-collaboration.png)

## Beta 发布范围（2026-12-22）

- Beta 默认界面隐藏 WebGPU 模型目录与下载/加载按钮：模型库改为「浏览器内的模型下载，暂未开放」说明；
  对话顶部在未连接本地服务时显示 BETA 提示；Onboarding 链接只显示 Beta 范围说明。
  这样默认入口只有两条可验证路径：**编辑器文本协同**与 **LM Studio 本地服务（真实 SSE）**。
- 设计评审仍可查看完整设计演示：在 web-lmstudio URL 加 `?mode=design`，或设置
  `localStorage['web-lmstudio.design-preview'] = '1'`。原 23 条 UI 设计原型测试与
  `capture-screenshots.mjs` 均显式启用这个设计预览标志；协同 E2E 则不启用，走默认 Beta 路径。
- 设备探测（WebGPU / Storage / Prompt API）、真实本地服务 SSE、BroadcastChannel 与编辑器写回不受影响；
  仍是设计演示的部分：WebGPU 模型目录、下载/加载的模拟进度/状态，以及未启用本地服务时的演示回复。

## 1. 做了什么

- 把原先名为 Localist 的「Chrome 浏览器里的 LM Studio」设计，暂定名 **web-lmstudio**，
  放到独立的 `web-lmstudio/` 目录；构建产物作为同源静态子应用发布到
  `web/public/web-lmstudio/`，可直接访问 `/web-lmstudio/index.html`。
- 在 Markdown 编辑器视图栏增加 **「用 web-lmstudio 协同」** 按钮（`Sparkles` 图标，
  在「画图」之后）。有选区时带选区；无选区时带当前文档全文。
- 新标签页打开 web-lmstudio，通过同源 **BroadcastChannel** 与编辑器双向协作：
  - 编辑器 → web-lmstudio：当前选区/全文、文档标题、文档 id 与编辑范围；
  - web-lmstudio → 编辑器：一键「替换选区 / 替换全文」或「插入到编辑器」。
- 连接真实本地模型：web-lmstudio 模型库里的「LM Studio 本地服务」原先只做连接
  测试，现在可以选模型并启用对话；`/v1/chat/completions` 以 SSE 流式接入，停止按钮
  会真的调用 `AbortController`。未启用本地服务时保留原设计的演示回复（并在界面标注）。
- 所有 28 个 locale 新增 9 个 `webLmStudio.*` 文案键（link / linkTitle / empty /
  blocked / appliedReplace / appliedInsert / appliedFallback / documentChanged /
  docSwitched），locale parity 通过。

## 2. 交互流程

```
编辑器标签页 A                                         web-lmstudio 标签页 B
─────────────────                                     ──────────────────────
点「用 web-lmstudio 协同」
  ├ 生成 sessionId + editorId
  └ window.open('/web-lmstudio/index.html?session=…&editor=…')

A: BroadcastChannel('mdp:web-lmstudio')  ◀──────────  B: 打开页面，创建同名 channel
                                         context.request
A: 读取当前 CodeMirror 选区/全文                    ──────────▶
   （有选区 = selection，否则 = document）
                                         context.update ──────────▶ 上方「EDITOR CONTEXT」卡
                                                                      + 快捷动作（润色 / 更简洁 / 提炼要点 / 续写 / 译成英文）

B: 快捷动作或手动提问
   promptContext 里带 <editor_context>…；可见消息只显示动作名
   若 localServer 启用 → 真实请求 /v1/chat/completions（SSE）
   否则 → 原「交互原型」演示回复
                                          assistant 完成后出现
                                          「替换选区/全文」「插入到编辑器」
                                          apply {requestId, docId, expected, from, to}
A: 校验当前文档仍是同一份、范围文字未变                            ─────▶
   ├ 未变：CodeMirror dispatch（保留撤销历史）并选中新文本
   ├ 选区变了：若 expected 在文档中唯一，替换它；否则插入到当前光标
   └ 文档变了：替换全文直接拒绝，并提示刷新上下文或插入
                                         apply.result {ok, message}
B: inline 反馈 + toast；成功后自动刷新上下文              ◀──────────────
```

### 2.1 协议

`web/src/utils/webLmStudioLink.ts` 与 `web-lmstudio/src/lib/editorBridge.ts` 各自定义
同构消息（同一 channel：`mdp:web-lmstudio`）：

| type | 方向 | 关键字段 |
|---|---|---|
| `context.request` | web-lmstudio → 编辑器 | `sessionId`, `editorId` |
| `context.update` | 编辑器 → web-lmstudio | `handoff: { sessionId, docId, documentTitle, document, text, scope, from, to, cursor, createdAt }` |
| `apply` | web-lmstudio → 编辑器 | `requestId`, `sessionId`, `editorId`, `docId`, `scope`, `mode: 'replace'|'insert'`, `text`, `expected`, `from`, `to` |
| `apply.result` | 编辑器 → web-lmstudio | `requestId`, `ok`, `message` |

- **不把正文写进 storage 做 handoff。** 页面加载后发 `context.request`，编辑器直接回传；
  重载页面可再要一次。没有把选区写进 URL（避免长文本被服务器/历史记录/日志记录）。
- **多编辑器标签页隔离。** 每次打开在 URL 带一个 `editorId`（该标签页 `sessionStorage`
  中的随机值）；所有消息只由同 `editorId` 的那一个编辑器响应，其他编辑器页忽略。
  `sessionId` 标识一次协同会话；web-lmstudio 用它在对话列表中找/建对应的
  `source: 'collab'` 对话（`collabSessionId` 字段，原标题「协同 · 文档名」）。
- **无回复也能降级。** 4000ms 内没收到 `context.update`，web-lmstudio 显示
  「没有收到编辑器上下文」与「重试连接」；仍可直接提问（只是没有编辑器上下文）。
- **交互协议不经过服务端。** 同源 BroadcastChannel；web-lmstudio 的对话请求只在
  用户启用本地服务后发往用户填写的 localhost / 局域网端点。

### 2.2 写回的冲突处理

`apply` 带发送时的 `expected`（当时的选中文本/全文快照）与 `from`/`to`：

- **replace + selection**：若当前文档 `slice(from, to) === expected`，直接替换原范围；
  否则若 `expected` 在当前文档中恰好出现一次，替换那一处；否则退化为插入到当前光标，
  返回 `appliedFallback`（提示原选区已变化）。
- **replace + document**：文档必须与 `expected` 完全一致才整体替换；否则不动并返回
  `documentChanged`。绝不覆盖用户在编辑器里刚写的东西。
- **insert**：在编辑器当前光标位置（`selection.main.to`）插入；自动补齐 Markdown 块
  前后所需的空行；不删除任何原文。若此时编辑器不在编辑视图（预览/导图/幻灯片），
  通过 `useEditorStore.getState().setContent` 更新内容。
- **其他文档**：`docId !== activeDocumentId` 时拒绝并返回 `docSwitched`。
- 写回经由 CodeMirror `view.dispatch`（而不是 setContent 重建），因此写入进入正常的
  撤销栈；用户可 Cmd/Ctrl+Z 撤销。
- 成功应用后 web-lmstudio 立即发一次 context.request 刷新上下文（替换后光标是
  折叠的，故上下文可能变成「全文」；这是编辑器当前状态的真实反映）。
- 编辑器端使用最长 7 秒的浮动提示 + web-lmstudio 端 inline 状态显示结果；`apply.result`
  对每个请求 id 只完成一次（6 秒超时，提示编辑器没有响应）。

### 2.3 URL 与构建

- 编辑器打开：`/web-lmstudio/index.html?session=<id>&editor=<editorId>`。使用
  `index.html` 是因为开发服务器（Vite）的 SPA fallback 会先接住无扩展名的
  `/web-lmstudio/`；生产 Nginx 两者都可服务。`buildWebLmStudioUrl()` 统一生成。
- 子应用的所有资源使用相对路径 `base: './'`。改完子应用后在 `web-lmstudio` 下运行
  `npm run build:web`（构建并同步到 `web/public/web-lmstudio/`）；同步后重新 `cd web && npm run build`。子应用入口及资源也会进入主站的 offline precache。
- 刷新子应用（有 session 参数）会重新请求上下文；原来的协同对话按 `collabSessionId`
  恢复，不会重复新建。
- 编辑器按钮在视图栏中，跨「编辑 / 预览 / 导图 / 幻灯片」均可见：非编辑视图没有
  CodeMirror view，因此取 store 中的全文作 document scope。

## 3. 真实本地模型接入

- `web-lmstudio/src/store.tsx` 新增 `localServer?: { baseUrl, modelId, apiKey?, useForChat }`
  与 `setLocalServer`。
- `ModelsView` 的连接弹窗：
  1. `GET {baseUrl}/models` 测通；
  2. 解析返回的模型 id 并以下拉选择；
  3. 「用此模型对话」把配置写进本地 state 并启用；
  4. runtime 卡片显示「已启用 · 模型名」，可停用 / 重新配置。
- 启用后：`beginGeneration` 走 `POST {baseUrl}/chat/completions`（`stream: true`，
  `temperature` / `top_p` / `max_tokens` 来自检查器设置）；SSE `data:` 行解析并逐段渲染；
  支持 OpenAI 风格的非流式 JSON 回退；`AbortController` 支持停止；错误（HTTP 状态 /
  CORS / 网络）在对话中显示明确的错误块，并给检查 Local Server 的下一步。
- 统计：用实际首字时间与用量（或估算）更新首字 / tok/s / tokens；模型选择器、检查器、
  composer 说明与消息标签均显示当前本地服务模型。系统提示词与上下文（collab 的
  `<editor_context>`）会包含在请求 messages 中。
- 未启用本地服务时仍是原型的模拟回复；界面上有 BETA 标记、composer 说明与
  「交互原型」设置页说明。**WebGPU 模型目录、下载与加载仍是设计演示**；Chrome 内置 AI
  仍只做真实 availability 探测，本轮没有接入它的对话。

### 3.1 安全与已知边界

- 本地服务地址/模型/可选 API Key 目前会随 `web-lmstudio.studio.v1` 存到 localStorage
  （原型整理；正式版应把 Key 移到内存/session storage，并默认不落盘）。本轮未要求在
  云端保存任何内容。
- 本地服务需要允许这个站点的 CORS（`*` 或 `http://127.0.0.1:3000`）。错误提示里会写。
- 这只是**浏览器当前地址上的同源协作**：两个标签页必须同源；关闭编辑器后 web-lmstudio
  仍可聊天，但写回会因没有响应方而超时提示，可复制结果。
- 没有做 CRDT / 实时逐字同步：发送的是选区（或全文）快照，刷新上下文是显式动作。
  一次替换/插入是原子事务（CodeMirror transaction），不是合并。
- 演示引擎的「润色 / 更简洁 / 提炼要点 / 续写」是确定性的本地简化演示（从选区抽取、
  去填充词、重排为列表），不会假装成模型输出；译成英文会明确提示连本地服务后再试。
- WebGPU 浏览器内推理（WebLLM）本次没有实现；「实现该方案」的当前落地是：
  完整交互界面 + 本地 OpenAI 兼容模型对话 + 双向编辑器文本协同。

## 4. 验证

- `web-lmstudio`：`npx tsc --noEmit`、`npm run build`、`node scripts/verify-ui.mjs`
  23/23 通过；`node scripts/verify-extension.mjs` 7/7 通过（Chrome for Testing）。
- 主站：`npx tsc --noEmit`、`npm run build` 通过（Vite + prerender + offline 376 URL /
  20.8 MB）；`npx tsx src/i18n/locales.test.ts` → 28 locale × 263 key 通过；
  `webLmStudioLink.test.ts` 通过。`npm run build` 已包含 `web/public/web-lmstudio/`。
- 协同 E2E：`node web-lmstudio/scripts/verify-editor-collab.mjs http://127.0.0.1:3000`
  通过 10/10 断言（真实编辑器 + 新标签页 + 同源 BroadcastChannel + 真实 SSE 模拟
  本地服务）：
  1. 编辑器加载；视图栏出现协同入口；
  2. 点击后新标签页 URL 携带 `session`/`editor`；
  3. 选区文本出现在上下文卡与 `.collab-scope = 选区`；对话标题为「协同 · 文档名」；
  4. 演示回复可「插入到编辑器」且原文本保持；
  5. 模型库接通 mock `/v1/models`，选择模型并启用；
  6. 改选区后「刷新上下文」读取新文字；
  7. 聊天通过本地服务 SSE 流式返回；请求体带 `<editor_context>` 与选中文字；
  8. 本地服务回复能「替换选区」写回编辑器，其它段落不变；
  9. 折叠光标后刷新上下文 → scope 变为「全文」；
 10. 两页无 console error。
  结果见 [`web-lmstudio-integration.json`](./web-lmstudio-integration.json)。
- 视觉：`web-lmstudio/docs/screenshots/` 重新生成（BETA 标识与新品牌名）；新增 `16-editor-entry.png` / `17-editor-collaboration.png`。
- `web` 既有回归：`editor-experience-check.mjs` 全通过；`responsive-layout-check.mjs` 全通过（因第 7 个动作，视图栏在 <680px 允许横向滑动，测试断言更新并记录在 `docs/responsive-layout.md`）。
- 生产预览：`vite preview`（dist）下同一套协同 E2E 10/10 通过。
- 仍未验证：真实 LM Studio 进程、WebLLM、Chrome 内置 AI 对话、CORS 失败提示以外的
  真实 HTTP 错误码与长文本冲突回退（由纯逻辑代码覆盖、E2E 为正常路径）。

## 5. 关键文件

| 文件 | 作用 |
|---|---|
| `web/src/utils/webLmStudioLink.ts` | 协议类型、URL 构造、选区/全文选择、单测辅助 |
| `web/src/components/Editor.tsx` | 协同按钮、上下文请求、apply 事务写回、冲突回退、通知 |
| `web-lmstudio/src/lib/editorBridge.ts` | web-lmstudio 端 BroadcastChannel hook；apply 请求/响应 |
| `web-lmstudio/src/views/ChatView.tsx` | 上下文卡、快捷动作、写回按钮、协同空态 |
| `web-lmstudio/src/store.tsx` | collab conversation、promptContext、本地服务 SSE generation、abort/统计 |
| `web-lmstudio/src/views/ModelsView.tsx` | 本地服务连接 → 选模型 → 启用 / 停用 |
| `web-lmstudio/src/components/Inspector.tsx` | 显示本地服务运行时；代理模型元数据 |
| `web-lmstudio/src/views/ChatView.tsx` · `Composer` | 本地服务模型 chip、真实生成说明 |
| `web/public/web-lmstudio/` | web-lmstudio 构建产物（同源静态子应用） |
| `web-lmstudio/scripts/verify-editor-collab.mjs` | 协同 E2E 检查 |
