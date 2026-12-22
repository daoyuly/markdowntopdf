import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CircleAlert,
  Cpu,
  HardDrive,
  LoaderCircle,
  Lock,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useStudio } from '../store';
import { Wordmark } from '../components/Wordmark';
import { isDesignPreview } from '../lib/beta';
import {
  formatGb,
  promptApiAvailable,
  promptApiLabel,
} from '../lib/format';
import type { ModelInfo } from '../types';

const STEP_COPY = [
  {
    index: '01',
    label: '检查设备',
    title: (
      <>
        Chrome，
        <br />
        就是你的
        <br />
        <em>模型运行时。</em>
      </>
    ),
    lede: '不用安装运行时，不用开终端。先花三秒，看看这台设备能跑什么。',
  },
  {
    index: '02',
    label: '选择模型',
    title: (
      <>
        选一颗
        <br />
        <em>刚好</em>的
        <br />
        本地大脑。
      </>
    ),
    lede: '不是越大越好。我们按图形缓冲与存储，挑一台设备带得动的模型。',
  },
  {
    index: '03',
    label: '开始对话',
    title: (
      <>
        留在
        <br />
        <em>本机，</em>
        <br />
        才叫本地。
      </>
    ),
    lede: '模型权重存入这个浏览器；对话与提示词不会上传。现在，准备第一颗本地大脑。',
  },
];

interface ProbeRowProps {
  icon: typeof Cpu;
  label: string;
  value: string;
  detail: string;
  state: 'ok' | 'warn' | 'pending';
}

function ProbeRow({ icon: Icon, label, value, detail, state }: ProbeRowProps) {
  return (
    <div className="probe-row">
      <span className="probe-icon">
        <Icon size={17} />
      </span>
      <div className="probe-copy">
        <strong>{label}</strong>
        <p>{detail}</p>
      </div>
      <span className={`probe-state probe-state-${state}`}>
        {state === 'pending' ? (
          <LoaderCircle size={13} className="spin" />
        ) : state === 'ok' ? (
          <CheckCircle2 size={13} />
        ) : (
          <CircleAlert size={13} />
        )}
        {value}
      </span>
    </div>
  );
}

function ChoiceCard({
  model,
  selected,
  disabled,
  onSelect,
}: {
  model: ModelInfo;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const statusText =
    model.status === 'loaded'
      ? '已加载'
      : model.status === 'installed'
        ? '已安装'
        : model.status === 'available'
          ? `需要下载 ${model.sizeGb.toFixed(2)} GB`
          : `${Math.round((model.progress ?? 0) * 100)}%`;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={`onb-choice ${selected ? 'is-selected' : ''}`}
      onClick={onSelect}
      disabled={disabled}
    >
      <span className={`model-mark model-mark-lg tone-${model.tone}`}>{model.glyph}</span>
      <span className="onb-choice-copy">
        <span className="onb-choice-top">
          <strong>{model.name}</strong>
          {selected && (
            <span className="choice-check">
              <Check size={12} />
            </span>
          )}
        </span>
        <span className="onb-choice-desc">{model.description}</span>
        <span className="onb-choice-specs">
          {model.params} · {model.quant} · {model.ctxLabel} 上下文 · {model.sizeGb.toFixed(2)} GB
        </span>
      </span>
      <span className="onb-choice-state">{statusText}</span>
    </button>
  );
}

export function OnboardingView() {
  const studio = useStudio();
  const {
    probe,
    refreshProbe,
    state,
    activeModel,
    downloadModel,
    loadModel,
    navigate,
    newConversation,
    toast,
  } = studio;
  const [step, setStep] = useState(0);
  const [chosenId, setChosenId] = useState('qwen2.5-3b');
  const [attemptingId, setAttemptingId] = useState<string | null>(null);

  const chosen = state.models.find((model) => model.id === chosenId) ?? state.models[0];
  const optionModels = useMemo(
    () =>
      ['qwen2.5-1.5b', 'qwen2.5-3b']
        .map((id) => state.models.find((model) => model.id === id))
        .filter((model): model is ModelInfo => Boolean(model)),
    [state.models],
  );

  useEffect(() => {
    if (!attemptingId) return;
    const model = state.models.find((item) => item.id === attemptingId);
    if (!model) return;
    if (model.status === 'installed') loadModel(model.id);
    if (model.status === 'loaded') {
      setAttemptingId(null);
      toast(`${model.shortName} 已就绪`, 'success');
    }
  }, [attemptingId, state.models, loadModel, toast]);

  const beginLoad = () => {
    if (!chosen) return;
    if (chosen.status === 'loaded') return;
    setAttemptingId(chosen.id);
    if (chosen.status === 'available') downloadModel(chosen.id);
    else if (chosen.status === 'installed') loadModel(chosen.id);
  };

  const enterStudio = () => {
    newConversation();
    toast('模型已就绪，开始对话吧', 'success');
  };

  const working =
    chosen.status === 'downloading' ||
    chosen.status === 'loading' ||
    Boolean(attemptingId && chosen.status !== 'loaded');
  const progress = Math.round((chosen.progress ?? 0) * 100);

  if (!isDesignPreview()) {
    return (
      <div className="onboarding">
        <header className="onb-top">
          <button type="button" className="brand-button onb-brand" onClick={() => navigate('chat')}>
            <Wordmark />
            <span className="brand-sub">LM STUDIO FOR CHROME</span>
          </button>
          <button type="button" className="text-btn onb-skip" onClick={() => navigate('chat')}>
            回到工作台
            <ArrowRight size={14} />
          </button>
        </header>
        <main className="onb-beta">
          <p className="eyebrow">BETA / ONBOARDING</p>
          <h1>
            先开放两件事：
            <br />
            <em>文本协同</em> 与 <em>本地模型</em>。
          </h1>
          <p className="onb-beta-lede">
            Beta 阶段，浏览器内 WebGPU 模型的设备引导、下载与加载暂未开放。
            当前可用的是编辑器文本协同，以及模型库里的 LM Studio 本地服务——
            用真实的本机模型进行流式对话。
          </p>
          <div className="onb-beta-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => navigate('models')}>
              去连接 LM Studio 本地服务
              <ArrowRight size={15} />
            </button>
            <button type="button" className="btn btn-ghost btn-lg" onClick={() => navigate('chat')}>
              回到对话
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="onboarding">
      <header className="onb-top">
        <button type="button" className="brand-button onb-brand" onClick={() => navigate('chat')}>
          <Wordmark />
          <span className="brand-sub">LM STUDIO FOR CHROME</span>
        </button>
        <button type="button" className="text-btn onb-skip" onClick={() => navigate('chat')}>
          跳过引导
          <ArrowRight size={14} />
        </button>
      </header>

      <main className="onb-grid">
        <aside className="onb-left">
          <p className="eyebrow onb-progress-label">
            SETUP / {String(step + 1).padStart(2, '0')} OF 03
          </p>
          <div className="onb-title-wrap">
            <span className="onb-watermark" aria-hidden="true">
              {STEP_COPY[step].index}
            </span>
            <h1>{STEP_COPY[step].title}</h1>
          </div>
          <p className="onb-lede">{STEP_COPY[step].lede}</p>
          <ol className="onb-step-list">
            {STEP_COPY.map((item, index) => (
              <li key={item.index}>
                <button
                  type="button"
                  className={`${index === step ? 'is-active' : ''} ${index < step ? 'is-done' : ''}`}
                  onClick={() => index < step && setStep(index)}
                  disabled={index >= step}
                >
                  <span>{index < step ? <Check size={12} /> : item.index}</span>
                  {item.label}
                </button>
              </li>
            ))}
          </ol>
          <div className="onb-aside-note">
            <Lock size={15} />
            <p>
              <strong>检测在本机完成。</strong>
              不上传硬件信息。这里调用的是浏览器真实的 WebGPU、Storage 与内置 AI 接口。
            </p>
          </div>
        </aside>

        <section className="onb-panel" aria-live="polite">
          {step === 0 && (
            <div className="onb-card">
              <div className="onb-card-head">
                <div>
                  <span className="eyebrow">CAPABILITY CHECK</span>
                  <h2>先看看你能跑什么</h2>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void refreshProbe()}
                >
                  <RefreshCw size={13} className={probe.status === 'pending' ? 'spin' : ''} />
                  重新检测
                </button>
              </div>
              <div className="probe-list">
                <ProbeRow
                  icon={Cpu}
                  label="WebGPU"
                  value={probe.status === 'pending' ? '检查中' : probe.webgpu ? '可用' : '不可用'}
                  detail={
                    probe.status === 'pending'
                      ? '正在向浏览器请求 GPU 适配器…'
                      : probe.webgpu
                        ? probe.adapterLabel
                        : '没有拿到适配器。可以改用 Chrome 内置 AI 或本地服务。'
                  }
                  state={probe.status === 'pending' ? 'pending' : probe.webgpu ? 'ok' : 'warn'}
                />
                <ProbeRow
                  icon={Cpu}
                  label="图形缓冲上限"
                  value={formatGb(probe.maxBufferSizeGb)}
                  detail="单个 GPU 缓冲区的最大尺寸，用于判断模型能否装进显存。"
                  state={probe.maxBufferSizeGb ? 'ok' : probe.status === 'pending' ? 'pending' : 'warn'}
                />
                <ProbeRow
                  icon={HardDrive}
                  label="本地存储"
                  value={formatGb(probe.storageQuotaGb)}
                  detail="浏览器为这个扩展源分配的存储配额，模型权重会缓存在这里。"
                  state={probe.storageQuotaGb ? 'ok' : probe.status === 'pending' ? 'pending' : 'warn'}
                />
                <ProbeRow
                  icon={Sparkles}
                  label="Chrome 内置 AI"
                  value={promptApiLabel(probe)}
                  detail={probe.promptDetail}
                  state={
                    probe.status === 'pending'
                      ? 'pending'
                      : promptApiAvailable(probe)
                        ? 'ok'
                        : 'warn'
                  }
                />
              </div>
              {probe.status === 'done' && !probe.webgpu && (
                <div className="onb-callout onb-callout-warn">
                  <CircleAlert size={15} />
                  没有检测到 WebGPU。你仍可以继续浏览，但 WebGPU 本地模型需要可用的适配器；也可以回到模型库连接 LM Studio 本地服务。
                </div>
              )}
              <div className="onb-card-foot">
                <span className="onb-footnote">调用的是真实浏览器 API，不是截图。</span>
                <button type="button" className="btn btn-primary" onClick={() => setStep(1)}>
                  继续，选模型
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="onb-card">
              <div className="onb-card-head">
                <div>
                  <span className="eyebrow">PICK A MODEL</span>
                  <h2>这台设备，适合哪一颗？</h2>
                </div>
                <span className="onb-hint-chip">已按 WebGPU 缓冲筛选</span>
              </div>
              <div className="onb-choice-list" role="radiogroup" aria-label="选择模型">
                {optionModels.map((model) => (
                  <ChoiceCard
                    key={model.id}
                    model={model}
                    selected={model.id === chosenId}
                    disabled={Boolean(attemptingId)}
                    onSelect={() => setChosenId(model.id)}
                  />
                ))}
              </div>
              <div className="onb-info-row">
                <span className="eyebrow">WHY THESE TWO</span>
                <p>
                  1.5B 更快、更省；3B 的中文写作与多轮指令更稳。两者都能在这台设备的
                  WebGPU 缓冲上限内运行。更多模型在模型库里。
                </p>
              </div>
              <div className="onb-card-foot">
                <button type="button" className="btn btn-ghost" onClick={() => setStep(0)}>
                  <ArrowLeft size={15} />
                  返回
                </button>
                <div className="onb-foot-actions">
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => navigate('models')}
                  >
                    看看模型库
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => setStep(2)}>
                    就用它
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="onb-card">
              <div className="onb-card-head">
                <div>
                  <span className="eyebrow">READY WHEN YOU ARE</span>
                  <h2>把它放到本机</h2>
                </div>
                <span className="onb-hint-chip">WebGPU</span>
              </div>
              <div className="onb-final-model">
                <span className={`model-mark model-mark-xl tone-${chosen.tone}`}>{chosen.glyph}</span>
                <div>
                  <span className="eyebrow">{chosen.author}</span>
                  <h3>{chosen.name}</h3>
                  <p>
                    {chosen.params} · {chosen.quant} · {chosen.sizeGb.toFixed(2)} GB · {chosen.license}
                  </p>
                </div>
              </div>
              {chosen.status === 'loaded' ? (
                <div className="onb-ready">
                  <span className="onb-ready-icon">
                    <Check size={18} />
                  </span>
                  <div>
                    <strong>模型已就绪</strong>
                    <p>权重在本地，WebGPU 引擎已加载。对话和记录都只在这台设备上。</p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="onb-progress-block">
                    <div className="onb-progress-line">
                      <span>
                        {chosen.status === 'downloading'
                          ? '正在下载并校验权重'
                          : chosen.status === 'loading'
                            ? '正在装载到 WebGPU'
                            : chosen.status === 'installed'
                              ? '已下载，等待加载'
                              : '准备好了'}
                      </span>
                      {working && <strong>{progress}%</strong>}
                    </div>
                    <div className="meter meter-large" aria-hidden="true">
                      <span style={{ width: `${working ? Math.max(progress, 4) : 0}%` }} />
                    </div>
                    <p className="onb-progress-note">
                      {chosen.status === 'available' && '这一步会在本机缓存模型权重。原型会用几秒钟的模拟进度演示。'}
                      {chosen.status === 'downloading' && '下载完成后会校验权重，再把它加载到 WebGPU。'}
                      {chosen.status === 'installed' && '权重已就绪，下一步把模型装入 WebGPU。'}
                      {chosen.status === 'loading' && '模型正在装载。单实例运行，旧的模型会自动卸载。'}
                    </p>
                  </div>
                  <div className="onb-load-action">
                    <button
                      type="button"
                      className="btn btn-primary btn-lg"
                      disabled={working}
                      onClick={beginLoad}
                    >
                      {working ? <LoaderCircle size={16} className="spin" /> : null}
                      {chosen.status === 'installed'
                        ? '加载模型'
                        : chosen.status === 'available'
                          ? `下载并加载 · ${chosen.sizeGb.toFixed(2)} GB`
                          : working
                            ? '请稍候…'
                            : '开始'}
                    </button>
                    <span>约 {chosen.sizeGb.toFixed(2)} GB 磁盘空间</span>
                  </div>
                </>
              )}
              <div className="onb-card-foot">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setStep(1)}
                  disabled={working}
                >
                  <ArrowLeft size={15} />
                  返回
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={enterStudio}
                  disabled={chosen.status !== 'loaded'}
                >
                  进入工作台
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="onb-bottom">
        <span>WEB-LMSTUDIO · DESIGN PROTOTYPE 0.1</span>
        <span>{activeModel.status === 'loaded' ? `当前 · ${activeModel.shortName}` : '等待选择模型'}</span>
      </footer>
    </div>
  );
}
