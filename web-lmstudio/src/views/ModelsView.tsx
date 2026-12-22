import { useMemo, useState } from 'react';
import {
  Cpu,
  Download,
  LoaderCircle,
  Play,
  RefreshCw,
  Server,
  Sparkles,
} from 'lucide-react';
import { useStudio } from '../store';
import { Modal } from '../components/Modal';
import { isDesignPreview } from '../lib/beta';
import {
  fitLabel,
  formatGb,
  promptApiAvailable,
  promptApiLabel,
  sumInstalledSize,
} from '../lib/format';
import type { ModelInfo } from '../types';

type Filter = 'all' | 'installed' | 'available';

function ModelAction({ model }: { model: ModelInfo }) {
  const { downloadModel, cancelDownload, loadModel } = useStudio();
  const percent = Math.round((model.progress ?? 0) * 100);

  if (model.status === 'downloading') {
    return (
      <div className="model-progress">
        <div className="progress-line">
          <span>下载中 {percent}%</span>
          <button type="button" onClick={() => cancelDownload(model.id)}>
            取消
          </button>
        </div>
        <div className="meter meter-small">
          <span style={{ width: `${percent}%` }} />
        </div>
      </div>
    );
  }

  if (model.status === 'loading') {
    return (
      <div className="model-progress">
        <div className="progress-line">
          <span>
            <LoaderCircle size={12} className="spin" /> 加载中 {percent}%
          </span>
        </div>
        <div className="meter meter-small">
          <span style={{ width: `${percent}%` }} />
        </div>
      </div>
    );
  }

  if (model.status === 'installed') {
    return (
      <button type="button" className="btn btn-sm" onClick={() => loadModel(model.id)}>
        <Play size={12} />
        加载
      </button>
    );
  }

  if (model.status === 'loaded') {
    return (
      <span className="loaded-label">
        <span className="dot dot-ok" />
        已加载
      </span>
    );
  }

  return (
    <button type="button" className="btn btn-sm btn-primary" onClick={() => downloadModel(model.id)}>
      <Download size={13} />
      下载
    </button>
  );
}

export function ModelsView() {
  const {
    state,
    probe,
    refreshProbe,
    activeModel,
    setLocalServer,
    toast,
  } = useStudio();
  const models = state.models;
  const [filter, setFilter] = useState<Filter>('all');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [connectorOpen, setConnectorOpen] = useState(false);
  const [endpoint, setEndpoint] = useState('http://localhost:1234/v1');
  const [apiKey, setApiKey] = useState('');
  const [connState, setConnState] = useState<'idle' | 'checking' | 'ok' | 'error'>('idle');
  const [connError, setConnError] = useState('');
  const [connCount, setConnCount] = useState(0);
  const [connModels, setConnModels] = useState<string[]>(
    state.localServer ? [state.localServer.modelId] : [],
  );
  const [connModel, setConnModel] = useState(state.localServer?.modelId ?? '');
  const serverActive = Boolean(state.localServer?.useForChat);
  const designPreview = isDesignPreview();

  const installed = models.filter((m) => ['installed', 'loaded', 'loading'].includes(m.status));
  const available = models.filter((m) => ['available', 'downloading'].includes(m.status));
  const installedSize = sumInstalledSize(models);
  const filtered = useMemo(() => {
    if (filter === 'installed') return installed;
    if (filter === 'available') return available;
    return models;
  }, [filter, models, installed, available]);
  const detailModel = detailId ? models.find((m) => m.id === detailId) ?? null : null;

  const webgpuHeading =
    probe.status === 'pending'
      ? '正在检查这台设备…'
      : probe.webgpu
        ? 'WebGPU 就绪'
        : '没有检测到 WebGPU';
  const hardwareDescription =
    probe.status === 'pending'
      ? '正在向浏览器请求 WebGPU 适配器与存储配额。'
      : probe.webgpu
        ? `${probe.adapterLabel}。推荐模型已按图形缓冲上限筛过一遍。`
        : '仍可使用 Chrome 内置 AI 或连接 LM Studio 本地服务。';

  const testConnector = async () => {
    setConnState('checking');
    setConnError('');
    const base = endpoint.trim().replace(/\/+$/, '');
    if (!base) {
      setConnState('error');
      setConnError('请先填写服务地址');
      return;
    }
    try {
      const response = await fetch(`${base}/models`, {
        headers: apiKey.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : undefined,
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { data?: unknown[] };
      const list = Array.isArray(data.data)
        ? data.data
            .map((item) =>
              typeof item === 'string' ? item : (item as { id?: string } | null)?.id ?? '',
            )
            .filter((id): id is string => Boolean(id))
        : [];
      setConnModels(list);
      setConnModel(list[0] ?? '');
      setConnCount(list.length);
      setConnState('ok');
      if (list.length === 0) {
        toast('连接成功，但服务里还没有已加载的模型', 'default');
      } else {
        toast(`已连接：发现 ${list.length} 个模型`, 'success');
      }
    } catch (error) {
      setConnState('error');
      setConnError(error instanceof Error ? error.message : String(error));
    }
  };

  const enableConnector = () => {
    const base = endpoint.trim().replace(/\/+$/, '');
    const modelId = connModel.trim();
    if (!base || !modelId) {
      setConnState('error');
      setConnError('请先填写服务地址并选择一个模型');
      return;
    }
    setLocalServer({
      baseUrl: base,
      modelId,
      apiKey: apiKey.trim() || undefined,
      useForChat: true,
    });
    toast(`已启用本地服务：${modelId}`, 'success');
    setConnectorOpen(false);
  };

  const disableConnector = () => {
    setLocalServer(null);
    toast('已停用本地服务，后续消息使用演示引擎', 'success');
    setConnectorOpen(false);
  };

  return (
    <div className="page-view">
      <div className="page-inner">
        <div className="page-heading">
          <div>
            <p className="eyebrow">MODEL LIBRARY</p>
            <h1>
              模型库<span className="heading-dot">.</span>
            </h1>
            <p className="page-lede">
              {designPreview
                ? '挑一颗适合这台设备的本地大脑。下载一次，之后离线也能用。'
                : 'Beta 阶段先开放 LM Studio 本地服务的真实流式对话；浏览器内 WebGPU 模型下载将在后续版本开放。'}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void refreshProbe()}
          >
            <RefreshCw size={14} className={probe.status === 'pending' ? 'spin' : ''} />
            重新检测
          </button>
        </div>

        <section className="hardware-panel" aria-label="设备能力检测">
          <div className="hardware-main">
            <span className="hardware-icon">
              <Cpu size={20} />
            </span>
            <div>
              <span className="eyebrow">THIS DEVICE</span>
              <h2>{webgpuHeading}</h2>
              <p>{hardwareDescription}</p>
            </div>
          </div>
          <div className="hardware-stats">
            <div>
              <span>图形缓冲上限</span>
              <strong>{formatGb(probe.maxBufferSizeGb)}</strong>
            </div>
            <div>
              <span>浏览器存储配额</span>
              <strong>{formatGb(probe.storageQuotaGb)}</strong>
            </div>
            <div>
              <span>Chrome 内置 AI</span>
              <strong className={promptApiAvailable(probe) ? 'stat-ok' : ''}>
                {promptApiLabel(probe)}
              </strong>
            </div>
            <div>
              <span>{designPreview ? '模型缓存' : '模型缓存（示例）'}</span>
              <strong>{installedSize.toFixed(2)} GB</strong>
            </div>
          </div>
        </section>

        {designPreview ? (
          <>
            <div className="library-bar">
              <div className="segmented" role="tablist" aria-label="筛选模型">
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'all'}
                  className={filter === 'all' ? 'is-active' : ''}
                  onClick={() => setFilter('all')}
                >
                  全部 <span>{models.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'installed'}
                  className={filter === 'installed' ? 'is-active' : ''}
                  onClick={() => setFilter('installed')}
                >
                  已安装 <span>{installed.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'available'}
                  className={filter === 'available' ? 'is-active' : ''}
                  onClick={() => setFilter('available')}
                >
                  待下载 <span>{available.length}</span>
                </button>
              </div>
              <span className="library-hint">WebGPU · WebLLM 预编译权重</span>
            </div>

            <div className="model-list">
              {filtered.map((model) => (
                <article
                  key={model.id}
                  className={`model-row ${model.id === activeModel.id ? 'is-active' : ''}`}
                >
                  <span className={`model-mark model-mark-lg tone-${model.tone}`}>{model.glyph}</span>
                  <div className="model-copy">
                    <div className="model-name-line">
                      <button
                        type="button"
                        className="model-name"
                        onClick={() => setDetailId(model.id)}
                        title="查看模型详情"
                      >
                        {model.name}
                      </button>
                      {model.id === activeModel.id && (
                        <span className="badge badge-running">
                          <span className="dot dot-ok" />
                          运行中
                        </span>
                      )}
                      {model.recommended && <span className="badge badge-rec">推荐</span>}
                    </div>
                    <p className="model-desc">{model.description}</p>
                    <div className="model-chips">
                      {model.strengths.map((strength) => (
                        <span key={strength}>{strength}</span>
                      ))}
                    </div>
                  </div>
                  <div className="model-meta-col">
                    <span className="eyebrow">权重</span>
                    <strong>{model.sizeGb.toFixed(2)} GB</strong>
                    <span>
                      {model.params} · {model.quant} · {model.ctxLabel}
                    </span>
                  </div>
                  <div className="model-fit">
                    <span className="eyebrow">适配度</span>
                    <span className="fit-dots" aria-hidden="true">
                      {[0, 1, 2, 3].map((dot) => (
                        <i key={dot} className={dot < model.fit ? 'is-on' : ''} />
                      ))}
                    </span>
                    <span className="fit-label">{fitLabel(model.fit)}</span>
                  </div>
                  <div className="model-action">
                    <ModelAction model={model} />
                  </div>
                </article>
              ))}
            </div>
          </>
        ) : (
          <section className="beta-gpu-panel" aria-label="WebGPU 模型状态">
            <span className="beta-gpu-mark">BETA</span>
            <div>
              <span className="eyebrow">WEBGPU · COMING SOON</span>
              <h2>浏览器内的模型下载，暂未开放。</h2>
              <p>
                Beta 只开放两条可验证的路径：编辑器文本协同，以及下方“其它运行时”里的
                LM Studio 本地服务（真实 SSE 流式对话）。本页的设备探测是真实浏览器 API
                的结果；WebGPU 模型目录、下载与加载状态仍是设计演示，所以这里不提供下载按钮。
              </p>
            </div>
          </section>
        )}

        <section className="runtime-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">OTHER RUNTIMES</p>
              <h2>不只一种本地方式</h2>
            </div>
            <p>同一条工作台，也能接上 Chrome 自己或你已有的本地服务。</p>
          </div>
          <div className="runtime-grid">
            <article className="runtime-card">
              <div className="runtime-card-head">
                <span className="runtime-icon">
                  <Sparkles size={18} />
                </span>
                <div>
                  <span className="eyebrow">CHROME BUILT-IN</span>
                  <h3>Chrome 内置 AI</h3>
                </div>
                <span className="runtime-tag">Chrome 托管</span>
              </div>
              <p>
                由 Chrome 直接管理的小模型，适合摘要、改写与简短的轻量问答。不用下载权重，也不用挑量化版本。
              </p>
              <div className="runtime-card-foot">
                <span className={`runtime-status ${promptApiAvailable(probe) ? 'is-ok' : ''}`}>
                  <span className="dot" />
                  {promptApiLabel(probe)}
                </span>
                <span className="runtime-note">由 Chrome 的 Prompt API 提供</span>
              </div>
            </article>

            <article className="runtime-card">
              <div className="runtime-card-head">
                <span className="runtime-icon">
                  <Server size={18} />
                </span>
                <div>
                  <span className="eyebrow">LOCAL SERVER</span>
                  <h3>LM Studio 本地服务</h3>
                </div>
                <span className="runtime-tag">localhost</span>
              </div>
              <p>
                已经装了 LM Studio？把它本机的 OpenAI 兼容服务接进来，在浏览器侧边栏里继续用你的 GGUF 模型。
              </p>
              <div className="connector-preview">
                <code>{state.localServer?.baseUrl ?? 'http://localhost:1234/v1'}</code>
                <span className={serverActive || connState === 'ok' ? 'connector-ok' : ''}>
                  {serverActive
                    ? `已启用 · ${state.localServer?.modelId ?? ''}`
                    : connState === 'ok'
                      ? `已连接 · ${connCount} 个模型`
                      : '未连接'}
                </span>
              </div>
              <div className="runtime-card-foot">
                <span className="runtime-note">
                  {serverActive ? '对话请求会直接发到你的本地服务' : '需要启动 Local Server 并允许 CORS'}
                </span>
                <div className="runtime-card-actions">
                  {serverActive && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        setLocalServer(null);
                        toast('已停用本地服务，后续消息使用演示引擎', 'success');
                      }}
                    >
                      停用
                    </button>
                  )}
                  <button type="button" className="btn btn-sm" onClick={() => setConnectorOpen(true)}>
                    配置连接
                  </button>
                </div>
              </div>
            </article>
          </div>
        </section>

        <p className="library-footnote">
          WebGPU 模型目录与下载、加载状态为设计演示；「LM Studio 本地服务」连接成功并启用后，
          对话会真实地流式请求本机的 OpenAI 兼容接口。
        </p>
      </div>

      <Modal
        open={Boolean(detailModel)}
        onClose={() => setDetailId(null)}
        eyebrow="MODEL CARD"
        title={detailModel?.name ?? '模型详情'}
        width={620}
      >
        {detailModel && (
          <div className="model-detail">
            <div className="model-detail-top">
              <span className={`model-mark model-mark-xl tone-${detailModel.tone}`}>
                {detailModel.glyph}
              </span>
              <div>
                <p className="model-author">{detailModel.author}</p>
                <p>{detailModel.description}</p>
              </div>
            </div>
            <div className="detail-grid">
              <div>
                <span className="eyebrow">参数量</span>
                <strong>{detailModel.params}</strong>
              </div>
              <div>
                <span className="eyebrow">权重</span>
                <strong>{detailModel.sizeGb.toFixed(2)} GB</strong>
              </div>
              <div>
                <span className="eyebrow">上下文</span>
                <strong>{detailModel.ctxLabel}</strong>
              </div>
              <div>
                <span className="eyebrow">许可</span>
                <strong>{detailModel.license}</strong>
              </div>
            </div>
            <div className="detail-note">
              <span className="eyebrow">为什么适合</span>
              <p>
                {fitLabel(detailModel.fit)}：预计需要约 {detailModel.vramGb.toFixed(1)} GB 图形内存。
                适配度按 WebGPU 缓冲上限与模型权重粗估，加载前仍会做一次二次校验。
              </p>
            </div>
            <div className="detail-tags">
              {detailModel.strengths.map((strength) => (
                <span key={strength}>{strength}</span>
              ))}
            </div>
            <div className="detail-foot">
              <span>来源：WebLLM prebuilt · 权重下载自 Hugging Face</span>
              <ModelAction model={detailModel} />
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={connectorOpen}
        onClose={() => setConnectorOpen(false)}
        eyebrow="LOCAL SERVER"
        title="连接 LM Studio"
        width={560}
      >
        <div className="connector-form">
          <p className="form-intro">
            在 LM Studio 的 <strong>Developer → Local Server</strong> 启动服务，并打开 CORS。
            测试连接后选择一个已加载的模型，即可把这个本地服务设为对话引擎。
          </p>
          <label className="form-field">
            <span>服务地址</span>
            <input
              value={endpoint}
              onChange={(event) => setEndpoint(event.target.value)}
              placeholder="http://localhost:1234/v1"
              spellCheck={false}
            />
          </label>
          <label className="form-field">
            <span>API Key（可选）</span>
            <input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="LM Studio 默认不需要"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {connState === 'error' && (
            <div className="connector-error" role="alert">
              <strong>连接失败：{connError}</strong>
              <p>
                请确认服务已启动、端口一致，并且允许浏览器跨域访问（CORS）。
                如果地址在另一台机器，请确认网络可达并配置允许的来源。
              </p>
            </div>
          )}
          {connState === 'ok' && (
            <div className="connector-success" role="status">
              {connModels.length > 0
                ? `已连接，发现 ${connCount} 个模型。选择要用于对话的模型：`
                : '连接成功，但服务里还没有已加载的模型。请先在 LM Studio 中加载一个模型。'}
            </div>
          )}
          {connState === 'ok' && connModels.length > 0 && (
            <label className="form-field">
              <span>对话模型</span>
              <select
                value={connModel}
                onChange={(event) => setConnModel(event.target.value)}
                aria-label="本地服务对话模型"
              >
                {connModels.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="form-actions">
            {state.localServer && (
              <button type="button" className="btn btn-ghost" onClick={disableConnector}>
                停用本地服务
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => setConnectorOpen(false)}>
              关闭
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void testConnector()}
              disabled={connState === 'checking'}
            >
              {connState === 'checking' ? <LoaderCircle size={14} className="spin" /> : null}
              测试连接
            </button>
            {connState === 'ok' && connModel && (
              <button type="button" className="btn btn-primary" onClick={enableConnector}>
                用此模型对话
              </button>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
