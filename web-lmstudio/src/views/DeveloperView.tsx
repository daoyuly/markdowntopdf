import { ArrowUpRight, Braces, Clock3, Lock, ShieldCheck, Terminal } from 'lucide-react';
import { useStudio } from '../store';
import { CodeBlock } from '../components/CodeBlock';
import { RangeControl, Toggle } from '../components/Controls';
import { formatClock, formatCount, getLatestStats } from '../lib/format';

const CURL_SNIPPET = `curl http://127.0.0.1:11435/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "qwen2.5-1.5b",
    "messages": [
      { "role": "user", "content": "用一句话解释 WebGPU" }
    ],
    "stream": true
  }'`;

const RESPONSE_SNIPPET = `data: {"choices":[{"delta":{"content":"WebGPU "}}]}
data: {"choices":[{"delta":{"content":"把并行计算交给 GPU。"}}]}
data: [DONE]`;

export function DeveloperView() {
  const {
    state,
    updateSettings,
    activeConversation,
    activeModel,
    probe,
    setInspectorOpen,
  } = useStudio();
  const stats = getLatestStats(activeConversation.messages);
  const time = formatClock(activeConversation.updatedAt);

  const runtimeLog = stats
    ? [
        `${time}  model.resident   ${stats.modelId}  loaded`,
        `${time}  prefill          ${formatCount(stats.promptTokens)} tokens  ${stats.ttft.toFixed(2)} s to first token`,
        `${time}  decode           ${formatCount(stats.completionTokens)} tokens  ${stats.tps.toFixed(1)} tok/s`,
        `${time}  boundary         browser only  ·  no network request`,
      ].join('\n')
    : `${time}  idle             waiting for the first message in this conversation`;

  return (
    <div className="page-view">
      <div className="page-inner">
        <div className="page-heading">
          <div>
            <p className="eyebrow">DEVELOPER</p>
            <h1>
              开发者<span className="heading-dot">.</span>
            </h1>
            <p className="page-lede">调参数、看计时，用熟悉的方式调用这台设备上的模型。</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInspectorOpen(true)}>
            <ArrowUpRight size={14} />
            打开检查器
          </button>
        </div>

        <div className="dev-grid">
          <section className="dev-card dev-gateway">
            <div className="dev-card-head">
              <span className="dev-icon">
                <Terminal size={18} />
              </span>
              <div>
                <p className="eyebrow">LOCAL GATEWAY · DESIGN PREVIEW</p>
                <h2>OpenAI 兼容的本地入口</h2>
              </div>
              <span className="preview-pill">未启用</span>
            </div>
            <p className="dev-lede">
              Chrome 扩展不能自己监听 TCP 端口。要把本地模型暴露给脚本和其他工具，需要一个很轻的
              <code>web-lmstudio-bridge</code> 伴随进程，把请求通过 Native Messaging 转交给浏览器里的运行时。
            </p>
            <div className="endpoint-block">
              <span className="eyebrow">BASE URL</span>
              <code>http://127.0.0.1:11435/v1</code>
              <span className="endpoint-method">POST /chat/completions</span>
            </div>
            <CodeBlock code={CURL_SNIPPET} language="bash" label="REQUEST" />
            <CodeBlock code={RESPONSE_SNIPPET} language="json" label="STREAM · SSE" dense />
            <p className="dev-note">
              这是后续版本的接口设计，原型不会启动这个端口。进入 MVP 之前，先验证流式取消和并发上限。
            </p>
          </section>

          <section className="dev-card dev-params">
            <div className="dev-card-head">
              <span className="dev-icon">
                <Braces size={18} />
              </span>
              <div>
                <p className="eyebrow">GENERATION</p>
                <h2>采样与输出</h2>
              </div>
            </div>
            <div className="dev-param-list">
              <RangeControl
                label="温度"
                value={state.settings.temperature}
                min={0}
                max={1.5}
                step={0.05}
                onChange={(temperature) => updateSettings({ temperature })}
                format={(value) => value.toFixed(2)}
                hint="越低越稳定；写代码建议 0.2–0.5。"
              />
              <RangeControl
                label="Top P"
                value={state.settings.topP}
                min={0.1}
                max={1}
                step={0.05}
                onChange={(topP) => updateSettings({ topP })}
                format={(value) => value.toFixed(2)}
                hint="只从累计概率达到该值的最小候选集中采样。"
              />
              <RangeControl
                label="最大输出"
                value={state.settings.maxTokens}
                min={128}
                max={2048}
                step={64}
                onChange={(maxTokens) => updateSettings({ maxTokens })}
                format={(value) => `${value} tokens`}
                hint="输出上限，不代表一定会用到。"
              />
            </div>
            <div className="switch-row">
              <div>
                <strong>JSON 模式</strong>
                <p>要求模型返回可解析的 JSON。原型只保存设置，不改变预设回复。</p>
              </div>
              <Toggle
                checked={state.settings.jsonMode}
                onChange={(jsonMode) => updateSettings({ jsonMode })}
                label="切换 JSON 模式"
              />
            </div>
          </section>

          <section className="dev-card dev-log">
            <div className="dev-card-head">
              <span className="dev-icon">
                <Clock3 size={18} />
              </span>
              <div>
                <p className="eyebrow">RUNTIME LOG</p>
                <h2>最近一次生成</h2>
              </div>
              <span className="preview-pill">{activeModel.shortName}</span>
            </div>
            <CodeBlock code={runtimeLog} label="TIMELINE" dense />
            <div className="dev-log-meta">
              <span>
                <span className="dot dot-ok" />
                本机引擎
              </span>
              <span>WebGPU · {probe.status === 'done' ? probe.adapterLabel : '探测中'}</span>
            </div>
          </section>

          <section className="dev-card dev-data">
            <div className="dev-card-head">
              <span className="dev-icon">
                <ShieldCheck size={18} />
              </span>
              <div>
                <p className="eyebrow">DATA BOUNDARY</p>
                <h2>数据去了哪里</h2>
              </div>
            </div>
            <ul className="boundary-list">
              <li>
                <span className="boundary-icon">
                  <Lock size={14} />
                </span>
                <div>
                  <strong>对话与提示词</strong>
                  <p>IndexedDB，只存在这个扩展的源里。无遥测、无账号。</p>
                </div>
              </li>
              <li>
                <span className="boundary-icon">
                  <Lock size={14} />
                </span>
                <div>
                  <strong>模型权重</strong>
                  <p>Cache Storage / OPFS。下载完成后推理不需要网络。</p>
                </div>
              </li>
              <li>
                <span className="boundary-icon">
                  <Lock size={14} />
                </span>
                <div>
                  <strong>当前页面上下文</strong>
                  <p>只有点下“总结本页”时才读取，并只放进这一轮 prompt。</p>
                </div>
              </li>
            </ul>
            <p className="dev-note">
              唯一的网络请求是第一次下载模型权重（以及你主动配置的远程端点）。原型不发送任何网络请求。
            </p>
          </section>
        </div>

        <p className="library-footnote">
          开发接口与 JSON 模式为设计预览；模型目录、下载与生成日志均为可交互的模拟数据。
        </p>
      </div>
    </div>
  );
}
