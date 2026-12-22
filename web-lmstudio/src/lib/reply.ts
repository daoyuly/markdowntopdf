export function generateReply(prompt: string, promptContext?: string): string {
  if (promptContext) return generateCollabReply(prompt, promptContext);
  const text = prompt.toLowerCase();

  if (text.includes('翻译') && (text.includes('离线') || text.includes('selected') || text.includes('选中'))) {
    return '> Treat offline as the default case, not an exception to handle.\n\n补充：前面半句也可以用更短、更有力的表达：**“Offline is the default, not the fallback.”**\n\n最后一版的语气更接近产品原则，而不是错误处理说明。';
  }

  if (text.includes('解释') && (text.includes('离线') || text.includes('选中') || text.includes('quote'))) {
    return '这句话的核心是**顺序问题**：先写本地，再考虑同步。\n\n- “默认场景”意味着离线时界面不降级、不弹错、不禁用主操作。\n- 网络恢复后做增量同步，而不是要求用户重新提交。\n- 设计上要为“尚未同步”的状态预留位置，比如列表里的一个小圆点。\n\n类比：先在纸上记下来，再决定什么时候把便签抄给同事。';
  }

  if (text.includes('总结') && (text.includes('这个页面') || text.includes('本页') || text.includes('页面'))) {
    return '**一句话**：把“本地优先”当作交互顺序，而不是一个需要专门进入的模式。\n\n**三条要点**\n\n1. 本地写入先成功，同步在后台完成；离线是默认路径。\n2. 冲突要给用户看得见的解决入口，不能用静默覆盖。\n3. 状态文案要具体：区分“已保存到本机”和“已同步到其他设备”。\n\n**可以马上试**：找一个写着“保存中…”的界面，把它拆成上面这两种状态，再检查断网时主操作是否仍然可用。';
  }

  if (text.includes('webgpu') || text.includes('webassembly') || text.includes('wasm')) {
    return '两者不是替代关系，而是分工不同：\n\n| | WebGPU | WebAssembly |\n|---|---|---|\n| 做什么 | 把图形与并行计算交给 GPU | 让 Rust、C++ 等语言在浏览器里高速运行 |\n| 运行什么 | WGSL 着色器与计算管线 | 编译后的 `.wasm` 字节码 |\n| 适合 | 模型推理、渲染、矩阵运算 | 复用高性能代码、处理非 GPU 逻辑 |\n\n**一句话记忆**：WASM 让代码“到处能跑”，WebGPU 让计算“跑得够快”。在浏览器里跑本地模型，通常是两者一起用。';
  }

  if (text.includes('会议') || text.includes('行动项') || text.includes('会议纪要')) {
    return '我把它收敛成了三件事，按优先级排列：\n\n1. **定稿新手引导文案** — 产品 · 周三  \n   顺手把首屏 3 步改成 2 步，按钮只保留一个主行动。\n2. **给出移动端侧栏的两套方案** — 设计 · 周五  \n   原文没写交付形式，建议每套各附一张关键帧和一个取舍点。\n3. **补齐 API 超时的重试与监控** — 后端 · 本周  \n   原文没有指名负责人，这里按上下文推断为后端，请确认。\n\n要贴进周报的话，我可以再压成一行一条的版本。';
  }

  if (text.includes('fetch') || text.includes('重试') || text.includes('typescript') || text.includes('代码')) {
    return '可以。把超时、重试和取消信号放在一个小封装里：\n\n```ts\nexport async function fetchWithRetry(\n  input: RequestInfo | URL,\n  init: RequestInit = {},\n  retries = 2,\n) {\n  for (let attempt = 0; ; attempt++) {\n    const timeout = AbortSignal.timeout(8_000);\n    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;\n    try {\n      const res = await fetch(input, { ...init, signal });\n      if (res.status >= 500 && attempt < retries) {\n        throw new Error(`HTTP ${res.status}`);\n      }\n      return res;\n    } catch (error) {\n      if (attempt >= retries || init.signal?.aborted) throw error;\n      await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** attempt));\n    }\n  }\n}\n```\n\n两点提醒：只对幂等请求自动重试；`AbortSignal.any` 可以同时响应调用方的取消和单次超时。';
  }

  if (text.includes('发布说明') || text.includes('邮件') || text.includes('文案')) {
    return '**主题：让文档里的图，也能继续编辑**\n\n这次更新只做三件事：编辑器中可直接粘贴截图；已插入的画图可以在预览里重新打开并原地更新；思维导图节点可编辑，并把改动写回 Markdown。\n\n内容仍然只保存在浏览器本地。完整说明与已知限制见帮助文档。';
  }

  if (text.includes('周报') || text.includes('复盘')) {
    return '**本周结果**\n\n- 完成三件与编辑器相关的小范围改进，并补充了对应的验收记录。\n- 修复了移动端在超长文档下的侧栏遮挡问题。\n\n**目前阻塞**\n\n- 还有一项真实设备上的性能数据没拿到；在此之前不做性能结论。\n\n**下周最重要的三件事**\n\n1. 验证新的模型选择流程。\n2. 导出全部数据的兼容性检查。\n3. 把错误提示统一成可行动的下一步。';
  }

  if (text.includes('你好') || text === 'hi' || text === 'hello') {
    return '你好，我正运行在这台设备上。可以让我整理记录、解释概念，或者写一小段代码。所有对话只会保存在这个浏览器里。';
  }

  return `先给结论：**这个问题可以拆成“目标 → 约束 → 下一步”来看。**\n\n- **目标**：${summarizeIntent(prompt)}\n- **约束**：先确认你手头有哪些材料、希望得到什么形式的结果，以及有没有时间限制。\n- **下一步**：先用一个最小样例试一次，再决定要不要扩大范围。\n\n如果你愿意补充一点背景，我可以直接给出一版可用的初稿。（这是设计原型里的预设回复。）`;
}

function summarizeIntent(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  return clean.length > 30 ? `“${clean.slice(0, 30).trim()}…”` : `“${clean}”`;
}

/* ---------- Editor collaboration: deterministic demo replies ---------- */

function extractEditorContext(promptContext: string): string {
  const match = promptContext.match(/<editor_context[^>]*>\n?([\s\S]*?)\n?<\/editor_context>/i);
  return (match?.[1] ?? promptContext).trim();
}

function tidyWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function generateCollabReply(prompt: string, promptContext: string): string {
  const contextText = extractEditorContext(promptContext);
  if (prompt.includes('润色')) {
    const polished = tidyWhitespace(contextText)
      .replace(/(^|\n)\s*(其实|然后|所以说|另外)，?/g, '$1')
      .replace(/非常{1,}/g, '很')
      .replace(/[，,]{2,}/g, '，');
    return polished || '（原选区为空）';
  }
  if (prompt.includes('更简洁')) {
    const concise = tidyWhitespace(contextText)
      .replace(/在某种意义上(来说)?[，,]?/g, '')
      .replace(/基本上[，,]?/g, '')
      .replace(/可以说[，,]?/g, '')
      .replace(/的话(?=[，。；\n])/g, '');
    return concise || '（原选区为空）';
  }
  if (prompt.includes('要点')) {
    const lines = contextText
      .split(/\n+/)
      .map((line) => line.replace(/^#{1,6}\s*/, '').replace(/^[-*>]\s*/, '').trim())
      .filter((line) => line.length > 6)
    if (lines.length === 0) return '- （原文太短，暂时提不出要点）'
    const picked = lines.slice(0, 5).map((line) => (line.length > 120 ? `${line.slice(0, 120)}…` : line))
    return picked.map((line) => `- ${line}`).join('\n')
  }
  if (prompt.includes('续写')) {
    const prefix = tidyWhitespace(contextText)
    const last = prefix.split(/\n+/).filter(Boolean).slice(-1)[0] ?? ''
    const ending = /[。！？.!?]$/.test(last) ? '' : '。'
    return `${prefix}${ending}\n\n进一步看，下一步可以先收敛出一个最小可执行的步骤，再根据反馈补全细节。`
  }
  if (prompt.includes('英文') || prompt.includes('翻译')) {
    return `（演示引擎）连接 LM Studio 本地服务后可以生成真实的英文译文。\n\n当前上下文的原文共 ${contextText.length} 个字符；配置完成后重新执行此动作即可。`
  }
  return generateReply(prompt)
}
