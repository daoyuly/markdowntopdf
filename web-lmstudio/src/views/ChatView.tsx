import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  Globe,
  LoaderCircle,
  Lock,
  PanelRight,
  Paperclip,
  Plus,
  RefreshCw,
  Replace,
  ClipboardPaste,
  Square,
} from 'lucide-react';
import { useStudio } from '../store';
import { CHAT_SUGGESTIONS } from '../data';
import {
  formatClock,
  formatCount,
  formatDateTime,
  getLatestStats,
} from '../lib/format';
import { Markdown } from '../components/Markdown';
import { useEditorCollab, type EditorApplyMode, type EditorHandoff } from '../lib/editorBridge';
import { isDesignPreview } from '../lib/beta';
import type { ChatMessage, ModelInfo } from '../types';

interface CollabQuickAction {
  id: string;
  label: string;
  instruction: string;
}

const COLLAB_QUICK_ACTIONS: CollabQuickAction[] = [
  {
    id: 'polish',
    label: '润色',
    instruction: '请润色下面的 Markdown 文本：保持原意、标题与列表结构，让表达更清晰自然。',
  },
  {
    id: 'shorten',
    label: '更简洁',
    instruction: '请把下面的 Markdown 文本改得更简洁清晰：保留全部事实和结构，删去重复与填充词。',
  },
  {
    id: 'bullets',
    label: '提炼要点',
    instruction: '请把下面的 Markdown 文本提炼成 3–5 条要点，使用 Markdown 列表输出。',
  },
  {
    id: 'continue',
    label: '续写',
    instruction: '请顺着下面 Markdown 文本的最后一段继续写一段，保持原有语气与 Markdown 风格。',
  },
  {
    id: 'translate',
    label: '译成英文',
    instruction: '请把下面的 Markdown 文本翻译成自然、准确的英文，保留 Markdown 格式。',
  },
];

const collabScopeLabel = (handoff: EditorHandoff) =>
  handoff.scope === 'selection' ? '选区' : '全文';

function buildCollabPromptContext(handoff: EditorHandoff, instruction?: string): string {
  const safeTitle = handoff.documentTitle.replace(/"/g, "'");
  const safeText = handoff.text.replace(/<\/editor_context>/g, '<\\/editor_context>');
  const intro =
    instruction ??
    '下面是用户正在 Markdown 编辑器里处理的文本。请结合用户消息来回答或修改它。';
  return [
    intro,
    '',
    `<editor_context source="markdown-editor" title="${safeTitle}" scope="${handoff.scope}">`,
    safeText,
    '</editor_context>',
    '',
    `用户选中的范围是：${collabScopeLabel(handoff)}。如果用户要求改写或生成文本，请只输出可以直接写回编辑器的最终正文；不要解释，也不要用代码围栏包裹（除非文本本身就是代码）。`,
  ].join('\n');
}

function collabExcerpt(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return '（空内容）';
  return flat.length > 240 ? `${flat.slice(0, 240)}…` : flat;
}

function CollabContextCard({
  handoff,
  status,
  busy,
  onRefresh,
  onAction,
}: {
  handoff: EditorHandoff;
  status: 'idle' | 'connecting' | 'connected' | 'unavailable';
  busy: boolean;
  onRefresh: () => void;
  onAction: (action: CollabQuickAction) => void;
}) {
  return (
    <section className="collab-panel" aria-label="来自编辑器的文本上下文">
      <div className="collab-panel-head">
        <div>
          <span className="eyebrow">EDITOR CONTEXT · 文本协同</span>
          <strong>
            <FileText size={13} />
            {handoff.documentTitle.trim() || '未命名文档'}
          </strong>
        </div>
        <span className="collab-scope">{collabScopeLabel(handoff)}</span>
      </div>
      <p className="collab-excerpt">{collabExcerpt(handoff.text)}</p>
      <div className="collab-actions">
        {COLLAB_QUICK_ACTIONS.map((action) => (
          <button
            key={action.id}
            type="button"
            disabled={busy}
            onClick={() => onAction(action)}
          >
            {action.label}
          </button>
        ))}
        <button
          type="button"
          className="collab-refresh"
          onClick={onRefresh}
          disabled={status === 'unavailable'}
          title="重新读取编辑器当前的选区或全文"
        >
          <RefreshCw size={12} />
          刷新上下文
        </button>
      </div>
    </section>
  );
}

function CollabEmptyState() {
  return (
    <div className="chat-empty collab-empty">
      <div className="empty-kicker">
        <span className="eyebrow">EDITOR CONTEXT READY</span>
        <span className="empty-rule" />
      </div>
      <h2 className="empty-title">
        让这段文字，
        <br />
        <em>更好一点。</em>
      </h2>
      <p className="empty-lede">
        点上面的快捷动作，或在下方直接提问。生成结果可以一键替换选区、替换全文，或插入到编辑器。
      </p>
      <p className="empty-foot">
        <Lock size={12} />
        上下文只来自你刚才在编辑器中选中的文字
      </p>
    </div>
  );
}


function ModelPicker({
  onClose,
  onPick,
}: {
  onClose: () => void;
  onPick: (model: ModelInfo) => void;
}) {
  const { state, activeModel, navigate } = useStudio();
  const available = state.models.filter(
    (m) => m.status === 'installed' || m.status === 'loaded' || m.status === 'loading',
  );

  return (
    <>
      <button type="button" className="popover-scrim" aria-label="关闭模型选择" onClick={onClose} />
      <div className="model-picker" role="dialog" aria-label="切换对话模型">
        <div className="picker-head">
          <div>
            <span className="eyebrow">切换模型</span>
            <strong>这台设备上的模型</strong>
          </div>
          <span className="picker-count">{available.length} 个可用</span>
        </div>
        <div className="picker-list">
          {available.map((model) => {
            const selected = model.id === activeModel.id;
            return (
              <button
                key={model.id}
                type="button"
                className={`picker-row ${selected ? 'is-selected' : ''}`}
                onClick={() => onPick(model)}
                disabled={model.status === 'loading'}
              >
                <span className={`model-mark tone-${model.tone}`}>{model.glyph}</span>
                <span className="picker-row-copy">
                  <strong>{model.shortName}</strong>
                  <small>
                    {model.params} · {model.quant} · {model.sizeGb.toFixed(2)} GB
                  </small>
                </span>
                <span className="picker-row-state">
                  {selected && model.status === 'loaded' && (
                    <>
                      <span className="dot dot-ok" /> 运行中
                    </>
                  )}
                  {model.status === 'installed' && '加载'}
                  {model.status === 'loading' && `加载中 ${Math.round((model.progress ?? 0) * 100)}%`}
                </span>
              </button>
            );
          })}
        </div>
        <div className="picker-foot">
          <button
            type="button"
            className="picker-link"
            onClick={() => {
              onClose();
              navigate('models');
            }}
          >
            <Plus size={14} /> 浏览模型库
          </button>
          <span>一次只驻留一个 WebGPU 模型</span>
        </div>
      </div>
    </>
  );
}

function EmptyState({ onSuggestion }: { onSuggestion: (prompt: string) => void }) {
  const { activeModel } = useStudio();
  return (
    <div className="chat-empty">
      <div className="empty-kicker">
        <span className="eyebrow">LOCAL · PRIVATE · READY</span>
        <span className="empty-rule" />
      </div>
      <h2 className="empty-title">
        今天，想让本机
        <br />
        <em>思考什么？</em>
      </h2>
      <p className="empty-lede">
        你正在和 <strong>{activeModel.shortName}</strong> 对话。模型与记录都留在这台设备上。
      </p>
      <div className="suggestion-grid">
        {CHAT_SUGGESTIONS.map((suggestion, index) => (
          <button
            key={suggestion.label}
            type="button"
            className="suggestion-card"
            onClick={() => onSuggestion(suggestion.prompt)}
          >
            <span className="suggestion-index">0{index + 1}</span>
            <span className="suggestion-copy">
              <strong>{suggestion.label}</strong>
              <small>{suggestion.detail}</small>
            </span>
            <ArrowUpRight size={17} className="suggestion-arrow" />
          </button>
        ))}
      </div>
      <p className="empty-foot">
        <Lock size={12} />
        提问时才会读取本文档 · 不会联网同步
      </p>
    </div>
  );
}

function MessageActions({
  message,
  canRegenerate,
  onCopy,
  onRegenerate,
  copied,
}: {
  message: ChatMessage;
  canRegenerate: boolean;
  onCopy: () => void;
  onRegenerate: () => void;
  copied: boolean;
}) {
  return (
    <div className="msg-actions">
      <button type="button" className="msg-action" onClick={onCopy} aria-label="复制回复">
        {copied ? <Check size={13} /> : <Copy size={13} />}
        {copied ? '已复制' : '复制'}
      </button>
      {canRegenerate && (
        <button type="button" className="msg-action" onClick={onRegenerate} aria-label="重新生成">
          <RefreshCw size={13} />
          重新生成
        </button>
      )}
      {message.stats && (
        <span className="msg-stats">
          <span>{formatCount(message.stats.completionTokens)} tokens</span>
          <span className="stats-sep">·</span>
          <span>{message.stats.tps.toFixed(1)} tok/s</span>
        </span>
      )}
    </div>
  );
}

export function ChatView() {
  const studio = useStudio();
  const {
    state,
    activeConversation,
    activeModel,
    composerDraft,
    setComposerDraft,
    sendMessage,
    stopGeneration,
    regenerate,
    generating,
    loadModel,
    selectConversation,
    newConversation,
    activateConversation,
    navigate,
    toast,
  } = studio;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const collab = useEditorCollab();
  const collabInitRef = useRef<string | null>(null);
  const [applyingMessageId, setApplyingMessageId] = useState<string | null>(null);
  const [applyFeedback, setApplyFeedback] = useState<{
    messageId: string;
    ok: boolean;
    text: string;
  } | null>(null);

  const messages = activeConversation.messages;
  const lastMessage = messages[messages.length - 1];
  const lastContentLength = lastMessage?.content.length ?? 0;
  const anyGenerating = Boolean(generating);
  const lastStats = getLatestStats(messages);
  const collabActive = Boolean(
    collab.sessionId && activeConversation.collabSessionId === collab.sessionId,
  );
  const localServer = state.localServer;
  const usingLocalServer = Boolean(localServer?.useForChat);
  const designPreview = isDesignPreview();

  // Open exactly one conversation per editor collaboration session.
  useEffect(() => {
    if (!collab.handoff || !collab.sessionId) return;
    if (collabInitRef.current === collab.sessionId) return;
    collabInitRef.current = collab.sessionId;
    const existing = state.conversations.find(
      (conversation) => conversation.collabSessionId === collab.sessionId,
    );
    if (existing) {
      activateConversation(existing.id);
      return;
    }
    newConversation({
      source: 'collab',
      title: `协同 · ${collab.handoff.documentTitle.trim() || '未命名文档'}`,
      collabSessionId: collab.sessionId,
    });
  }, [
    collab.handoff,
    collab.sessionId,
    state.conversations,
    activateConversation,
    newConversation,
  ]);

  useEffect(() => {
    setApplyFeedback(null);
    setApplyingMessageId(null);
  }, [activeConversation.id]);

  const sidepanelHref = useMemo(() => {
    const url = new URL(window.location.href);
    url.hash = '';
    url.search = '';
    return new URL('sidepanel.html', url).toString();
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [activeConversation.id, messages.length, lastContentLength, generating]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
  }, [composerDraft]);

  useEffect(() => {
    if (window.innerWidth > 900) textareaRef.current?.focus();
  }, [activeConversation.id]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen]);

  const submit = () => {
    if (!composerDraft.trim() || anyGenerating) return;
    if (collabActive && collab.handoff) {
      sendMessage(composerDraft, {
        contextLabel: `编辑器${collabScopeLabel(collab.handoff)}`,
        promptContext: buildCollabPromptContext(collab.handoff),
      });
      return;
    }
    sendMessage(composerDraft);
  };

  const handleCollabAction = (action: CollabQuickAction) => {
    if (!collab.handoff || anyGenerating) return;
    sendMessage(action.label, {
      contextLabel: `编辑器${collabScopeLabel(collab.handoff)}`,
      promptContext: buildCollabPromptContext(collab.handoff, action.instruction),
    });
  };

  const handleApplyToEditor = async (message: ChatMessage, mode: EditorApplyMode) => {
    if (applyingMessageId) return;
    setApplyingMessageId(message.id);
    setApplyFeedback(null);
    try {
      const result = await collab.applyToEditor(message.content, mode);
      setApplyFeedback({ messageId: message.id, ok: result.ok, text: result.message });
      toast(result.message, result.ok ? 'success' : 'default');
      if (result.ok) collab.refresh();
    } finally {
      setApplyingMessageId(null);
    }
  };

  const handlePick = (model: ModelInfo) => {
    setPickerOpen(false);
    if (model.status === 'loaded') return;
    if (model.status === 'installed') {
      loadModel(model.id);
      toast(`正在加载 ${model.shortName}`, 'success');
      return;
    }
    navigate('models');
  };

  const copyMessage = async (message: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(message.content);
    } catch {
      const area = document.createElement('textarea');
      area.value = message.content;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopiedId(message.id);
    window.setTimeout(() => setCopiedId((current) => (current === message.id ? null : current)), 1600);
  };

  const exportConversation = () => {
    const lines = [
      `# ${activeConversation.title}`,
      '',
      `> 导出自 web-lmstudio · ${formatDateTime(Date.now())}`,
      '',
      ...messages.flatMap((m) => [
        `## ${m.role === 'user' ? '你' : 'web-lmstudio'}`,
        '',
        m.content,
        '',
      ]),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${activeConversation.title.replace(/[\\/:*?"<>|]/g, '').trim() || 'web-lmstudio-conversation'}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    toast('已导出为 Markdown', 'success');
  };

  const lastAssistantIndex = messages.map((m) => m.role).lastIndexOf('assistant');

  return (
    <div className="chat-view">
      <header className="chat-header">
        <div className="chat-heading">
          <h1>{activeConversation.title}</h1>
          <p>
            {messages.length
              ? `${messages.length} 条消息 · 更新于 ${formatDateTime(activeConversation.updatedAt)}`
              : '新的本地对话'}
          </p>
        </div>
        <div className="chat-header-actions">
          {usingLocalServer && localServer ? (
            <button
              type="button"
              className="model-switch-btn"
              onClick={() => navigate('models')}
              title="在模型库中配置本地服务"
            >
              <span className="model-mark tone-sky">L</span>
              <span className="model-switch-copy">
                <strong>{localServer.modelId}</strong>
                <small>LM Studio · {localServer.baseUrl.replace(/^https?:\/\//, '')}</small>
              </span>
              <ChevronDown size={15} />
            </button>
          ) : (
            <div className="model-switch">
              <button
                type="button"
                className="model-switch-btn"
                onClick={() => setPickerOpen((open) => !open)}
                aria-haspopup="dialog"
                aria-expanded={pickerOpen}
              >
                <span className={`model-mark tone-${activeModel.tone}`}>{activeModel.glyph}</span>
                <span className="model-switch-copy">
                  <strong>{activeModel.shortName}</strong>
                  <small>{activeModel.params} · {activeModel.quant} · WebGPU</small>
                </span>
                <ChevronDown size={15} />
              </button>
              {pickerOpen && <ModelPicker onClose={() => setPickerOpen(false)} onPick={handlePick} />}
            </div>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="导出对话为 Markdown"
            onClick={exportConversation}
            title="导出为 Markdown"
          >
            <Download size={17} />
          </button>
        </div>
      </header>

      <div className="chat-scroll" ref={scrollRef}>
        {!designPreview && !usingLocalServer && (
          <div className="beta-banner" role="status">
            <span className="beta-banner-chip">BETA</span>
            <p>
              尚未连接本地模型。下面的对话与指标是界面示例；要获得真实回复，请在「模型库 →
              LM Studio 本地服务」连接本机的 OpenAI 兼容服务。
            </p>
            <button type="button" onClick={() => navigate('models')}>
              去连接
            </button>
          </div>
        )}
        {collab.sessionId && !collab.handoff && (
          <div className="collab-missing" role="status">
            {collab.status === 'connecting' || collab.status === 'idle'
              ? '正在从编辑器读取文本上下文…'
              : '没有收到编辑器上下文。请从编辑器里的「用 web-lmstudio 协同」链接打开，或直接在下方提问。'}
            {collab.status === 'unavailable' && (
              <button type="button" onClick={collab.refresh}>
                重试连接
              </button>
            )}
          </div>
        )}
        {collabActive && collab.handoff && (
          <CollabContextCard
            handoff={collab.handoff}
            status={collab.status}
            busy={anyGenerating}
            onRefresh={collab.refresh}
            onAction={handleCollabAction}
          />
        )}
        {messages.length === 0 ? (
          collabActive ? (
            <CollabEmptyState />
          ) : (
            <EmptyState
              onSuggestion={(prompt) => {
                setComposerDraft(prompt);
                textareaRef.current?.focus();
              }}
            />
          )
        ) : (
          <div className="messages">
            <div className="chat-dayline">
              <span>对话开始于 {formatDateTime(messages[0].createdAt)}</span>
            </div>
            {messages.map((message, index) =>
              message.role === 'user' ? (
                <article key={message.id} className="msg msg-user">
                  <div className="msg-user-meta">
                    <span>你</span>
                    <time>{formatClock(message.createdAt)}</time>
                  </div>
                  {message.contextLabel && (
                    <span className="context-tag">
                      <Globe size={12} />
                      {message.contextLabel}
                    </span>
                  )}
                  <div className="user-bubble">
                    <Markdown>{message.content}</Markdown>
                  </div>
                </article>
              ) : (
                <article key={message.id} className="msg msg-assistant">
                  <span className="assistant-mark" aria-hidden="true">
                    l<span>.</span>
                  </span>
                  <div className="assistant-main">
                    <div className="msg-meta">
                      <strong>web-lmstudio</strong>
                      <span className="msg-model-tag">
                        {usingLocalServer && localServer
                          ? localServer.modelId
                          : state.models.find((m) => m.id === message.stats?.modelId)?.shortName ??
                            activeModel.shortName}
                      </span>
                      <time>{formatClock(message.createdAt)}</time>
                    </div>
                    <div className="assistant-text">
                      {message.content ? (
                        <Markdown>{message.content}</Markdown>
                      ) : (
                        <div className="thinking">
                          <span className="thinking-dots" aria-hidden="true">
                            <i />
                            <i />
                            <i />
                          </span>
                          正在本机生成
                        </div>
                      )}
                      {message.pending && message.content && (
                        <div className="generating-line">
                          <span className="pulse-dot" />
                          {usingLocalServer && localServer
                            ? `${localServer.modelId} 正在生成…`
                            : `${activeModel.shortName} 正在本机生成…`}
                        </div>
                      )}
                    </div>
                    {!message.pending && (
                      <MessageActions
                        message={message}
                        copied={copiedId === message.id}
                        canRegenerate={
                          index === lastAssistantIndex && !anyGenerating && index === messages.length - 1
                        }
                        onCopy={() => void copyMessage(message)}
                        onRegenerate={regenerate}
                      />
                    )}
                    {!message.pending &&
                      collabActive &&
                      collab.handoff &&
                      index === lastAssistantIndex && (
                        <div className="collab-apply-row">
                          <button
                            type="button"
                            className="collab-apply-btn is-primary"
                            onClick={() => void handleApplyToEditor(message, 'replace')}
                            disabled={applyingMessageId !== null}
                          >
                            {applyingMessageId === message.id ? (
                              <LoaderCircle size={12} className="spin" />
                            ) : (
                              <Replace size={12} />
                            )}
                            {collab.handoff.scope === 'selection' ? '替换选区' : '替换全文'}
                          </button>
                          <button
                            type="button"
                            className="collab-apply-btn"
                            onClick={() => void handleApplyToEditor(message, 'insert')}
                            disabled={applyingMessageId !== null}
                          >
                            <ClipboardPaste size={12} />
                            插入到编辑器
                          </button>
                          {applyFeedback?.messageId === message.id && (
                            <span
                              role="status"
                              className={`collab-apply-feedback ${
                                applyFeedback.ok ? 'is-ok' : 'is-error'
                              }`}
                            >
                              {applyFeedback.text}
                            </span>
                          )}
                        </div>
                      )}
                  </div>
                </article>
              ),
            )}
            <div className="messages-end">
              <span>本地生成 · 仅保存在此浏览器</span>
              {lastStats && (
                <span className="messages-end-stats">
                  首字 {lastStats.ttft.toFixed(2)} s · {lastStats.tps.toFixed(1)} tok/s
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="composer-area">
        <div className="composer-inner">
          <div className="composer">
            <textarea
              ref={textareaRef}
              value={composerDraft}
              onChange={(event) => setComposerDraft(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  submit();
                }
              }}
              rows={1}
              placeholder={
                usingLocalServer && localServer
                  ? `问 ${localServer.modelId} 任何问题…`
                  : `问 ${activeModel.shortName} 任何问题…`
              }
              aria-label="消息内容"
            />
            <div className="composer-bar">
              <div className="composer-left">
                <button
                  type="button"
                  className="composer-tool"
                  onClick={() => toast('文件上下文将在下一版支持')}
                >
                  <Paperclip size={14} />
                  添加资料
                </button>
                <a className="composer-tool" href={sidepanelHref} target="_blank" rel="noreferrer">
                  <PanelRight size={14} />
                  从当前页面提问
                </a>
              </div>
              <div className="composer-right">
                <span className="composer-key">Enter 发送 · Shift+Enter 换行</span>
                {anyGenerating ? (
                  <button
                    type="button"
                    className="send-btn is-stop"
                    onClick={stopGeneration}
                    aria-label="停止生成"
                    title="停止生成"
                  >
                    <Square size={14} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="send-btn"
                    onClick={submit}
                    disabled={!composerDraft.trim()}
                    aria-label="发送消息"
                  >
                    <ArrowUp size={18} />
                  </button>
                )}
              </div>
            </div>
          </div>
          <p className="composer-note">
            <Lock size={11} />
            上下文只在本机处理
            <span className="note-sep">·</span>
            {usingLocalServer && localServer
              ? `正在通过 ${localServer.modelId} 的本地服务生成`
              : '交互原型：回复为预设文本，不调用真实模型'}
          </p>
        </div>
      </div>
    </div>
  );
}
