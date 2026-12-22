import type {
  ChatSettings,
  Conversation,
  ModelInfo,
  PromptTemplate,
  StudioState,
} from './types';

export const DEFAULT_SYSTEM_PROMPT =
  '你是一名可靠的中文本地助手。先给结论，再给必要的理由；不确定时直接说明，不要编造。';

export const DEFAULT_SETTINGS: ChatSettings = {
  theme: 'light',
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  temperature: 0.7,
  topP: 0.95,
  maxTokens: 512,
  jsonMode: false,
};

const MODELS: ModelInfo[] = [
  {
    id: 'qwen2.5-1.5b',
    name: 'Qwen2.5 1.5B Instruct',
    shortName: 'Qwen2.5 1.5B',
    author: 'Alibaba',
    glyph: 'Q',
    tone: 'clay',
    params: '1.5B',
    quant: 'Q4',
    sizeGb: 1.05,
    ctxLabel: '4K',
    ctxTokens: 4096,
    vramGb: 1.6,
    license: 'Apache 2.0',
    description: '中文能力和指令跟随都很稳的小模型，适合摘要、改写与结构化输出。这台设备上的默认选择。',
    strengths: ['中文写作', '结构化输出', '响应快'],
    fit: 4,
    recommended: true,
    status: 'loaded',
    speedTps: 38.4,
    firstTokenSec: 0.83,
  },
  {
    id: 'llama-3.2-1b',
    name: 'Llama 3.2 1B Instruct',
    shortName: 'Llama 3.2 1B',
    author: 'Meta',
    glyph: 'L',
    tone: 'sky',
    params: '1B',
    quant: 'Q4',
    sizeGb: 0.81,
    ctxLabel: '4K',
    ctxTokens: 4096,
    vramGb: 1.3,
    license: 'Llama 3.2 Community',
    description: '非常轻的英文对话模型。回答短、首字快，适合把上下文留给更长的资料。',
    strengths: ['英文对话', '低占用', '首字快'],
    fit: 4,
    status: 'installed',
    speedTps: 44.1,
    firstTokenSec: 0.61,
  },
  {
    id: 'gemma-2-2b',
    name: 'Gemma 2 2B Instruct',
    shortName: 'Gemma 2 2B',
    author: 'Google',
    glyph: 'G',
    tone: 'moss',
    params: '2B',
    quant: 'Q4',
    sizeGb: 1.68,
    ctxLabel: '4K',
    ctxTokens: 4096,
    vramGb: 2.4,
    license: 'Gemma Terms of Use',
    description: '体积不大，但多语言理解与常识问答的表现相当均衡，适合作第二意见。',
    strengths: ['多语言', '知识问答', '表达自然'],
    fit: 3,
    status: 'available',
    speedTps: 27.3,
    firstTokenSec: 1.06,
  },
  {
    id: 'qwen2.5-3b',
    name: 'Qwen2.5 3B Instruct',
    shortName: 'Qwen2.5 3B',
    author: 'Alibaba',
    glyph: 'Q',
    tone: 'gold',
    params: '3B',
    quant: 'Q4',
    sizeGb: 2.1,
    ctxLabel: '4K',
    ctxTokens: 4096,
    vramGb: 2.8,
    license: 'Apache 2.0',
    description: '更大一档的中文模型。多轮对话与长一点的写作任务更稳，但下载和加载都更慢。',
    strengths: ['多轮对话', '中文写作', '复杂指令'],
    fit: 3,
    status: 'available',
    speedTps: 23.6,
    firstTokenSec: 1.22,
  },
  {
    id: 'deepseek-r1-1.5b',
    name: 'DeepSeek R1 Distill 1.5B',
    shortName: 'DeepSeek R1 1.5B',
    author: 'DeepSeek',
    glyph: 'D',
    tone: 'plum',
    params: '1.5B',
    quant: 'Q4',
    sizeGb: 1.12,
    ctxLabel: '4K',
    ctxTokens: 4096,
    vramGb: 1.8,
    license: 'MIT',
    description: '会先把问题想一遍再回答的蒸馏模型。适合拆解、比较与简单数学，首字等待会更久。',
    strengths: ['推理拆解', '数学', '比较分析'],
    fit: 3,
    status: 'available',
    speedTps: 19.8,
    firstTokenSec: 2.4,
  },
];

const PROMPTS: PromptTemplate[] = [
  {
    id: 'meeting-actions',
    title: '会议 → 行动项',
    description: '把零散的会议记录，整理成负责人清楚、时间明确的三件事。',
    content:
      '把下面的会议记录整理成行动项。每条包含：行动、负责人、截止时间。原文没有的信息写“未明确”，不要猜测。\n\n{{input}}',
    tag: '工作',
    featured: true,
    builtin: true,
  },
  {
    id: 'long-to-five',
    title: '长文 → 五句话',
    description: '用五句话还原文档的主旨，并单独列出原文没有回答的问题。',
    content:
      '请把下面的长文压缩成五句话。第一句给主旨，后面四句给关键论据；最后另起一行，列出原文没有回答的两个问题。\n\n{{input}}',
    tag: '阅读',
    builtin: true,
  },
  {
    id: 'strict-review',
    title: '严格但友善的代码评审',
    description: '先指出真正会出问题的地方，再谈风格，并给出最小修改建议。',
    content:
      '请评审下面的代码改动。先列出会导致错误、数据丢失或安全问题的地方；再谈可读性与风格。每条建议给出最小修改方式，不要重写整个文件。\n\n{{input}}',
    tag: '工程',
    builtin: true,
  },
  {
    id: 'quiet-email',
    title: '把邮件写得克制清楚',
    description: '保留事实与请求，去掉客套、口号和多余形容词。',
    content:
      '把下面的草稿改成一封简洁、克制的工作邮件。保留所有事实与具体请求，删除客套话和形容词。长度控制在 180 字以内，给出主题行。\n\n{{input}}',
    tag: '表达',
    builtin: true,
  },
  {
    id: 'weekly-notes',
    title: '周报整理',
    description: '从流水账里提炼出结果、风险和下周的关键动作。',
    content:
      '把下面的本周记录整理成周报：做成了什么（只写结果）、还卡在哪里（写清阻塞）、下周最重要的三件事。不要编造数据。\n\n{{input}}',
    tag: '工作',
    builtin: true,
  },
  {
    id: 'explain-like-a-friend',
    title: '讲给外行的朋友听',
    description: '先打一个日常生活的比方，再解释它为什么成立。',
    content:
      '请把这个概念讲给一个没有相关背景的朋友：先用一个日常生活的比方解释，再说清这个比方哪里不准确，最后用三句话总结。\n\n概念：{{input}}',
    tag: '学习',
    builtin: true,
  },
];

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

export function createSeedState(): StudioState {
  const now = Date.now();

  const conversations: Conversation[] = [
    {
      id: 'conv-actions',
      title: '会议纪要 → 行动项',
      source: 'studio',
      createdAt: now - 8 * MIN,
      updatedAt: now - 6 * MIN,
      messages: [
        {
          id: 'msg-actions-1',
          role: 'user',
          content:
            '把下面这段会议记录整理成三件最重要的行动项，并标出负责人和截止时间。\n\n> 周三前，产品把新手引导的文案定稿；设计在周五前给出移动端侧栏的两个方案；后端同学本周补上 API 超时的重试和监控。',
          createdAt: now - 8 * MIN,
        },
        {
          id: 'msg-actions-2',
          role: 'assistant',
          content:
            '三件事，按优先级排：\n\n1. **定稿新手引导文案** — 负责人：产品 · 截止：周三  \n   先把首屏的 3 步压到 2 步，再统一按钮文案。\n2. **提交移动端侧栏方案** — 负责人：设计 · 截止：周五  \n   原文只写了“两个方案”，没有说明交付形式；建议每套各附一张关键帧。\n3. **补齐 API 超时重试与监控** — 负责人：后端 · 截止：本周  \n   原文没有点名负责人，我按上下文归到后端，请确认。\n\n需要的话，我可以把它改成一张可以直接贴进周报的表格。',
          createdAt: now - 6 * MIN,
          stats: {
            promptTokens: 412,
            completionTokens: 186,
            tps: 38.4,
            ttft: 0.83,
            modelId: 'qwen2.5-1.5b',
          },
        },
      ],
    },
    {
      id: 'conv-page',
      title: '总结当前页面',
      source: 'sidepanel',
      createdAt: now - 3 * HOUR,
      updatedAt: now - 2 * HOUR,
      messages: [
        {
          id: 'msg-page-1',
          role: 'user',
          content: '总结这个页面，并列出我可以立刻试的一条建议。',
          createdAt: now - 3 * HOUR,
          contextLabel: 'fieldnotes.dev · Local-first interfaces',
        },
        {
          id: 'msg-page-2',
          role: 'assistant',
          content:
            '**一句话**：先让本地读写成为默认路径，再把网络当作增强项。\n\n**三条要点**\n\n1. 本地写入先成功，同步在后台完成；离线不是错误状态。\n2. 冲突要给用户看得见的解决入口，而不是静默覆盖。\n3. 同步状态要具体：区分“已保存到本机”和“已同步到其他设备”。\n\n**可以马上试**：把“保存中…”拆成两个状态，并在断网时保留完整可用的编辑体验。',
          createdAt: now - 2 * HOUR - 30_000,
          stats: {
            promptTokens: 1240,
            completionTokens: 203,
            tps: 34.8,
            ttft: 1.08,
            modelId: 'qwen2.5-1.5b',
          },
        },
      ],
    },
    {
      id: 'conv-webgpu',
      title: 'WebGPU 和 WebAssembly 的区别',
      source: 'studio',
      createdAt: now - 26 * HOUR,
      updatedAt: now - 25 * HOUR,
      messages: [
        {
          id: 'msg-web-1',
          role: 'user',
          content: '用三句话解释 WebGPU 和 WebAssembly 的区别，最好带一个类比。',
          createdAt: now - 26 * HOUR,
        },
        {
          id: 'msg-web-2',
          role: 'assistant',
          content:
            '**WebGPU 是给 GPU 派活儿的接口，WebAssembly 是让浏览器跑得动别的语言编译结果的容器。**\n\n- **WebGPU**：面向图形与并行计算，跑 WGSL 着色器；模型推理里的矩阵运算主要靠它加速。\n- **WebAssembly**：一份可移植的字节码，Rust / C++ 等语言编译后能在浏览器里接近原生速度执行。它本身不等于 GPU 加速。\n- 放在一起看：WASM 负责“到处能跑”，WebGPU 负责“算得够快”。浏览器端跑本地模型，通常两者都会用到。',
          createdAt: now - 25 * HOUR,
          stats: {
            promptTokens: 128,
            completionTokens: 162,
            tps: 31.7,
            ttft: 0.91,
            modelId: 'qwen2.5-1.5b',
          },
        },
      ],
    },
    {
      id: 'conv-release',
      title: '给团队写一封发布说明',
      source: 'studio',
      createdAt: now - 2 * DAY - 3 * HOUR,
      updatedAt: now - 2 * DAY - 3 * HOUR,
      messages: [
        {
          id: 'msg-release-1',
          role: 'user',
          content:
            '给团队写一封发布说明，说明这次只做了三件事：粘贴图片、可编辑画图、思维导图编辑。语气克制，不要像营销。',
          createdAt: now - 2 * DAY - 3 * HOUR,
        },
        {
          id: 'msg-release-2',
          role: 'assistant',
          content:
            '**这周，编辑器多了三种“画出来”的方式。**\n\n- **粘贴图片**：截图后直接粘贴进 Markdown，预览与导出一致。\n- **画图可编辑**：在预览里点击已插入的画图，回到原来的画板继续修改。\n- **思维导图可编辑**：节点可以增删改，改动会写回 Markdown，而不是只留下一张静态图。\n\n所有内容仍然只保存在你的浏览器里。完整说明和已知限制见帮助文档。',
          createdAt: now - 2 * DAY - 3 * HOUR + 40_000,
          stats: {
            promptTokens: 84,
            completionTokens: 141,
            tps: 35.9,
            ttft: 0.72,
            modelId: 'qwen2.5-1.5b',
          },
        },
      ],
    },
  ];

  return {
    version: 1,
    conversations,
    activeConversationId: 'conv-actions',
    activeModelId: 'qwen2.5-1.5b',
    models: MODELS.map((m) => ({ ...m, strengths: [...m.strengths] })),
    prompts: PROMPTS.map((p) => ({ ...p })),
    settings: { ...DEFAULT_SETTINGS },
    localServer: null,
  };
}

export const CHAT_SUGGESTIONS = [
  {
    label: '整理会议记录',
    detail: '把零散决定变成负责人明确的行动项',
    prompt:
      '把下面这段会议记录整理成行动项：周三前，产品把新手引导文案定稿；设计周五前给出移动端侧栏的两个方案；后端本周补上 API 超时的重试和监控。',
  },
  {
    label: '解释一个技术概念',
    detail: 'WebGPU 与 WebAssembly 到底怎么分工',
    prompt: '用三句话解释 WebGPU 和 WebAssembly 的区别，最好带一个类比。',
  },
  {
    label: '写一个工具函数',
    detail: 'TypeScript：超时、取消与指数退避',
    prompt: '用 TypeScript 写一个 fetchWithRetry，要求支持超时、取消和指数退避。',
  },
];

export const PAGE_CONTEXT = {
  site: 'fieldnotes.dev',
  title: 'Local-first interfaces',
  subtitle: '12 条本地优先界面工作原则',
  selection: '把离线当成默认场景，而不是异常处理。',
};
