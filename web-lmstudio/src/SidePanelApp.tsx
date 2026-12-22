import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Globe,
  Lock,
  Maximize2,
  PanelRight,
  Square,
  SquarePen,
  X,
} from 'lucide-react';
import { useStudio } from './store';
import { PAGE_CONTEXT } from './data';
import { Markdown } from './components/Markdown';
import { Wordmark } from './components/Wordmark';
import { ToastRegion } from './components/ToastRegion';
import { formatClock } from './lib/format';

const QUICK_PROMPTS = {
  summary: '总结这个页面，并列出我可以立刻试的一条建议。',
  explain: '解释选中的这句话：“把离线当成默认场景，而不是异常处理。”',
  translate: '把选中的这句话翻译成英文，并保留原意。',
};

export function SidePanelApp() {
  const studio = useStudio();
  const {
    state,
    activeConversation,
    activeModel,
    composerDraft,
    setComposerDraft,
    sendMessage,
    stopGeneration,
    generating,
    newConversation,
    activateConversation,
  } = studio;
  const [contextVisible, setContextVisible] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (activeConversation.source === 'sidepanel') return;
    const existing = [...state.conversations]
      .filter((c) => c.source === 'sidepanel')
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (existing) activateConversation(existing.id);
    else newConversation({ source: 'sidepanel' });
  }, [
    activeConversation.source,
    state.conversations,
    activateConversation,
    newConversation,
  ]);

  const messages = activeConversation.messages;
  const lastContentLength = messages[messages.length - 1]?.content.length ?? 0;
  const anyGenerating = Boolean(generating);
  const isGeneratingHere = generating?.convId === activeConversation.id;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, lastContentLength, generating, activeConversation.id]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [composerDraft]);

  const openStudio = () => {
    const chromeApi = (window as unknown as {
      chrome?: { runtime?: { id?: string; getURL?: (path: string) => string }; tabs?: { create?: (props: { url: string }) => void } };
    }).chrome;
    if (chromeApi?.runtime?.id && chromeApi.tabs?.create && chromeApi.runtime.getURL) {
      chromeApi.tabs.create({ url: chromeApi.runtime.getURL('app/index.html') });
      return;
    }
    window.open(new URL('index.html', window.location.href).toString(), '_blank', 'noopener');
  };

  const submit = () => {
    if (!composerDraft.trim() || anyGenerating) return;
    sendMessage(composerDraft);
  };

  const ask = (prompt: string) => {
    if (anyGenerating) return;
    sendMessage(prompt);
  };

  const contextCard = contextVisible ? (
    <section className="sp-context-card" aria-label="当前页面上下文">
      <div className="sp-context-head">
        <span className="eyebrow">
          <Globe size={12} />
          当前页面
        </span>
        <button
          type="button"
          className="icon-btn icon-btn-small"
          aria-label="移除页面上下文"
          onClick={() => setContextVisible(false)}
        >
          <X size={14} />
        </button>
      </div>
      <div className="sp-page-row">
        <span className="sp-favicon">F</span>
        <div className="sp-page-copy">
          <strong>{PAGE_CONTEXT.title}</strong>
          <span>{PAGE_CONTEXT.site} · {PAGE_CONTEXT.subtitle}</span>
        </div>
      </div>
      <blockquote className="sp-quote">“{PAGE_CONTEXT.selection}”</blockquote>
      <div className="sp-quick-actions">
        <button type="button" disabled={anyGenerating} onClick={() => ask(QUICK_PROMPTS.summary)}>
          总结本页
        </button>
        <button type="button" disabled={anyGenerating} onClick={() => ask(QUICK_PROMPTS.explain)}>
          解释这段
        </button>
        <button type="button" disabled={anyGenerating} onClick={() => ask(QUICK_PROMPTS.translate)}>
          翻译
        </button>
      </div>
    </section>
  ) : (
    <button
      type="button"
      className="sp-context-restore"
      onClick={() => setContextVisible(true)}
    >
      <PanelRight size={14} />
      添加上下文 · 当前页面
    </button>
  );

  return (
    <div className="sidepanel-stage">
      <div className="sp-stage-head">
        <span className="eyebrow">CHROME SIDE PANEL</span>
        <span>360 – 480 px · 和当前页面对话</span>
      </div>

      <div className="sp-shell">
        <header className="sp-header">
          <div className="sp-brand-row">
            <Wordmark compact />
            <span className="sp-badge">SIDE PANEL</span>
          </div>
          <div className="sp-header-actions">
            <button
              type="button"
              className="icon-btn"
              aria-label="新建侧边栏对话"
              title="新建侧边栏对话"
              onClick={() => newConversation({ source: 'sidepanel' })}
            >
              <SquarePen size={17} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="在完整工作台打开"
              title="在完整工作台打开"
              onClick={openStudio}
            >
              <Maximize2 size={17} />
            </button>
          </div>
        </header>

        <div className="sp-thread-title">
          <span className="eyebrow">THREAD</span>
          <strong>{activeConversation.title}</strong>
        </div>

        {contextCard}

        <div className="sp-messages" ref={scrollRef}>
          {messages.length === 0 ? (
            <div className="sp-empty">
              <span className="sp-empty-mark">l.</span>
              <h2>这个页面，你想知道什么？</h2>
              <p>选中一段文字，或直接在这个页面上提问。上下文只会在你点头后读取。</p>
            </div>
          ) : (
            messages.map((message) =>
              message.role === 'user' ? (
                <div key={message.id} className="sp-msg sp-msg-user">
                  <div className="sp-msg-meta">
                    <span>你</span>
                    <time>{formatClock(message.createdAt)}</time>
                  </div>
                  <div className="sp-user-bubble">
                    <Markdown>{message.content}</Markdown>
                  </div>
                </div>
              ) : (
                <article key={message.id} className="sp-msg sp-msg-assistant">
                  <span className="assistant-mark" aria-hidden="true">
                    l<span>.</span>
                  </span>
                  <div className="sp-assistant-main">
                    <div className="sp-msg-meta">
                      <strong>web-lmstudio</strong>
                      <span>{activeModel.shortName}</span>
                    </div>
                    <div className="sp-assistant-text">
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
                          本地生成中…
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              ),
            )
          )}
        </div>

        <div className="sp-composer-area">
          <div className="sp-composer">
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
              placeholder={contextVisible ? '基于当前页面提问…' : '问本地模型任何问题…'}
              aria-label="侧边栏消息内容"
            />
            <div className="sp-composer-bar">
              <span className="sp-model-chip">
                <span className="dot dot-ok" />
                {activeModel.shortName}
              </span>
              {anyGenerating ? (
                <button
                  type="button"
                  className="send-btn is-stop"
                  onClick={stopGeneration}
                  aria-label="停止生成"
                >
                  <Square size={13} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="send-btn"
                  onClick={submit}
                  disabled={!composerDraft.trim()}
                  aria-label="发送侧边栏消息"
                >
                  <ArrowUp size={17} />
                </button>
              )}
            </div>
          </div>
          <p className="sp-footnote">
            <Lock size={11} /> 仅在本机处理 · 未启用本地服务时为演示回复
          </p>
        </div>
      </div>

      <p className="sp-stage-note">
        加载 <code>extension/</code> 后，点击工具栏的 web-lmstudio 图标即可在 Chrome 侧边栏看到同一个界面。
      </p>
      <ToastRegion />
    </div>
  );
}
