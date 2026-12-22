import { Gauge, Lock, X } from 'lucide-react';
import { useStudio } from '../store';
import {
  clamp,
  contextUsedTokens,
  formatCount,
  getLatestStats,
} from '../lib/format';
import { RangeControl } from './Controls';

export function Inspector() {
  const {
    activeConversation,
    activeModel,
    state,
    updateSettings,
    inspectorOpen,
    setInspectorOpen,
    probe,
  } = useStudio();
  const stats = getLatestStats(activeConversation.messages);
  const used = contextUsedTokens(activeConversation, state.settings.systemPrompt);
  const contextPercent = clamp((used / activeModel.ctxTokens) * 100, 0, 100);
  const chromeVersion = /Chrome\/(\d+)/.exec(navigator.userAgent)?.[1];
  const localServer = state.localServer;
  const serverActive = Boolean(localServer?.useForChat);
  const serverHost = localServer
    ? localServer.baseUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')
    : '';

  return (
    <aside
      className={`inspector ${inspectorOpen ? 'is-open' : 'is-closed'}`}
      aria-label="运行检查器"
    >
      <div className="inspector-head">
        <span className="eyebrow">RUN INSPECTOR</span>
        <button
          type="button"
          className="icon-btn inspector-close"
          aria-label="关闭检查器"
          onClick={() => setInspectorOpen(false)}
        >
          <X size={16} />
        </button>
      </div>

      <section className="inspector-section">
        <div className="section-label-row">
          <span className="eyebrow">运行时</span>
          <span className="state-badge">
            <span className="dot dot-ok" />
            {serverActive ? '本地服务' : activeModel.status === 'loaded' ? '已加载' : '已选择'}
          </span>
        </div>
        {serverActive && localServer ? (
          <>
            <div className="inspector-model">
              <span className="model-mark tone-sky">L</span>
              <div>
                <strong title={localServer.modelId}>{localServer.modelId}</strong>
                <span>LM Studio · OpenAI 兼容</span>
              </div>
            </div>
            <dl className="spec-list">
              <div>
                <dt>服务</dt>
                <dd title={localServer.baseUrl}>{serverHost}</dd>
              </div>
              <div>
                <dt>传输</dt>
                <dd>SSE 流式</dd>
              </div>
              <div>
                <dt>状态</dt>
                <dd>已启用</dd>
              </div>
            </dl>
          </>
        ) : (
          <>
            <div className="inspector-model">
              <span className={`model-mark tone-${activeModel.tone}`}>{activeModel.glyph}</span>
              <div>
                <strong>{activeModel.shortName}</strong>
                <span>{activeModel.params} · {activeModel.quant} · WebGPU</span>
              </div>
            </div>
            <dl className="spec-list">
              <div>
                <dt>上下文</dt>
                <dd>{activeModel.ctxLabel}</dd>
              </div>
              <div>
                <dt>权重</dt>
                <dd>{activeModel.sizeGb.toFixed(2)} GB</dd>
              </div>
              <div>
                <dt>许可</dt>
                <dd title={activeModel.license}>{activeModel.license}</dd>
              </div>
            </dl>
          </>
        )}
      </section>

      <section className="inspector-section">
        <div className="section-label-row">
          <span className="eyebrow">本次生成</span>
          <Gauge size={14} className="muted-icon" />
        </div>
        <div className="stat-grid">
          <div>
            <span>首字</span>
            <strong>{stats ? `${stats.ttft.toFixed(2)} s` : '—'}</strong>
          </div>
          <div>
            <span>速度</span>
            <strong>{stats ? stats.tps.toFixed(1) : '—'}<small> tok/s</small></strong>
          </div>
          <div>
            <span>输出</span>
            <strong>{stats ? formatCount(stats.completionTokens) : '—'}<small> token</small></strong>
          </div>
        </div>
        <p className="inspector-footnote">指标来自本地引擎的计时，不含界面渲染。</p>
      </section>

      <section className="inspector-section">
        <div className="section-label-row">
          <span className="eyebrow">上下文</span>
          <span className="context-numbers">
            {formatCount(used)} / {formatCount(activeModel.ctxTokens)}
          </span>
        </div>
        <div className="meter" aria-hidden="true">
          <span style={{ width: `${contextPercent}%` }} />
        </div>
        <div className="context-scale">
          <span>系统提示词</span>
          <span>对话历史</span>
          <span>剩余</span>
        </div>
        <label className="field-label" htmlFor="system-prompt">
          系统提示词
        </label>
        <textarea
          id="system-prompt"
          className="system-prompt-input"
          rows={4}
          value={state.settings.systemPrompt}
          onChange={(event) => updateSettings({ systemPrompt: event.target.value })}
          spellCheck={false}
        />
      </section>

      <section className="inspector-section">
        <div className="section-label-row">
          <span className="eyebrow">采样</span>
          <span className="context-numbers">新消息生效</span>
        </div>
        <RangeControl
          label="温度"
          value={state.settings.temperature}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(temperature) => updateSettings({ temperature })}
          format={(value) => value.toFixed(2)}
        />
        <RangeControl
          label="Top P"
          value={state.settings.topP}
          min={0.1}
          max={1}
          step={0.05}
          onChange={(topP) => updateSettings({ topP })}
          format={(value) => value.toFixed(2)}
        />
        <RangeControl
          label="最大输出"
          value={state.settings.maxTokens}
          min={128}
          max={2048}
          step={64}
          onChange={(maxTokens) => updateSettings({ maxTokens })}
          format={(value) => `${value} tokens`}
        />
      </section>

      <div className="inspector-runner">
        <span className="dot dot-ok" />
        <span>
          WebGPU{chromeVersion ? ` · Chrome ${chromeVersion}` : ''}
          {probe.status === 'done' && probe.adapterLabel ? ` · ${probe.adapterLabel}` : ''}
        </span>
        <Lock size={12} />
      </div>
    </aside>
  );
}
