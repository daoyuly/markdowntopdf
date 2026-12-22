# web-lmstudio 原型扩展壳

这是一个 Chrome Manifest V3 的展示壳：把 `../dist` 构建出来的同一套界面接到
Chrome 的 **Side Panel** 和一个完整标签页入口上。它不含模型推理，只演示
Chrome 里真正会出现的两个界面：

- 点击工具栏的 web-lmstudio 图标 → 打开侧边栏（`app/sidepanel.html`）
- `⌘⇧L` / `Ctrl+Shift+L` → 打开完整工作台（`app/index.html`）

## 加载

```bash
cd ..
npm run build:extension   # 构建并同步到 extension/app
# Chrome → chrome://extensions → 打开「开发者模式」→ 加载已解压的扩展程序 → 选择 web-lmstudio/extension
```

加载后，扩展的 `app/` 里是打包后的静态文件；修改 `src/` 后需要重新执行
`npm run build:extension`。

## 设计边界

- `permissions: ["sidePanel", "storage"]` + 可选的 localhost host permission。
- `background.js` 只设置「点击图标打开侧边栏」和快捷键入口。
- 架构设计中真正的 WebGPU 推理应放在 offscreen document 的 worker 里，并且
  WebLLM 的 JS/WASM 必须打包在扩展内（MV3 不允许远程代码）。这里的原型没有接入。
- 「连接 LM Studio」的界面会测试 `http://localhost:1234/v1/models`；从本扩展页
  直接 fetch 需要你在 Chrome 扩展详情里授予可选的 localhost host permission，或
  让 LM Studio 允许 CORS。它只验证连接，不代理推理。
