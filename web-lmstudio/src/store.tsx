import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createSeedState, DEFAULT_SETTINGS } from './data';
import { generateReply } from './lib/reply';
import { PENDING_PROBE, probeHardware } from './lib/probe';
import {
  estimateTokens,
  makeConversationId,
  makeConversationTitle,
  makeMessageId,
} from './lib/format';
import type {
  ChatMessage,
  ChatSettings,
  Conversation,
  ConversationSource,
  HardwareProbe,
  MessageStats,
  ModelInfo,
  PromptTemplate,
  StudioState,
  ThemeMode,
  ToastItem,
  ViewId,
  LocalServerConfig,
  SendMessageOptions,
} from './types';

const STORAGE_KEY = 'web-lmstudio.studio.v1';
const ROUTES: ViewId[] = ['chat', 'models', 'prompts', 'developer', 'onboarding'];

function readRoute(): ViewId {
  if (typeof window === 'undefined') return 'chat';
  const value = window.location.hash.replace(/^#\/?/, '');
  return (ROUTES as string[]).includes(value) ? (value as ViewId) : 'chat';
}

function hydrateState(): StudioState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioState>;
      if (
        parsed &&
        parsed.version === 1 &&
        Array.isArray(parsed.conversations) &&
        parsed.conversations.length > 0 &&
        Array.isArray(parsed.models) &&
        parsed.models.length > 0
      ) {
        const seed = createSeedState();
        const models = parsed.models.map((m) => {
          if (m.status === 'downloading') return { ...m, status: 'available' as const, progress: undefined };
          if (m.status === 'loading') return { ...m, status: 'installed' as const, progress: undefined };
          return { ...m, progress: undefined };
        });
        const conversations = parsed.conversations.map((c) => ({
          ...c,
          source: (c.source ?? 'studio') as ConversationSource,
          messages: c.messages.map((m) =>
            m.pending ? { ...m, pending: false, content: m.content || '（生成已中断）' } : m,
          ),
        }));
        const activeConversationId = conversations.some((c) => c.id === parsed.activeConversationId)
          ? (parsed.activeConversationId as string)
          : conversations[0].id;
        const activeModelId =
          models.find((m) => m.id === parsed.activeModelId)?.id ??
          models.find((m) => m.status === 'loaded')?.id ??
          seed.activeModelId;
        return {
          version: 1,
          conversations,
          activeConversationId,
          activeModelId,
          models,
          prompts: Array.isArray(parsed.prompts) && parsed.prompts.length > 0 ? parsed.prompts : seed.prompts,
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
          localServer: parsed.localServer ?? null,
        };
      }
    }
  } catch {
    // Corrupt or unavailable localStorage: fall back to a fresh demo state.
  }
  return createSeedState();
}

type ModelTimerKind = 'download' | 'load';
interface ModelTimer {
  timer: number;
  kind: ModelTimerKind;
}

interface Generation {
  convId: string;
  messageId: string;
  /** Used by the simulation path; empty for a real local-server reply. */
  reply: string;
  index: number;
  timer: number | null;
  modelId: string;
  tps: number;
  ttft: number;
  promptTokens: number;
  kind: 'sim' | 'local-server';
  abort?: AbortController;
}

interface StudioContextValue {
  route: ViewId;
  navigate: (view: ViewId) => void;
  state: StudioState;
  activeConversation: Conversation;
  activeModel: ModelInfo;
  probe: HardwareProbe;
  refreshProbe: () => Promise<void>;
  resolvedTheme: 'light' | 'dark';
  toasts: ToastItem[];
  toast: (message: string, tone?: ToastItem['tone']) => void;
  generating: { convId: string; messageId: string } | null;
  composerDraft: string;
  setComposerDraft: (value: string) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  inspectorOpen: boolean;
  setInspectorOpen: (open: boolean | ((open: boolean) => boolean)) => void;
  newConversation: (options?: {
    draft?: string;
    source?: ConversationSource;
    title?: string;
    collabSessionId?: string;
  }) => string;
  selectConversation: (id: string) => void;
  activateConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  clearConversations: () => void;
  sendMessage: (text: string, options?: SendMessageOptions) => void;
  stopGeneration: () => void;
  regenerate: () => void;
  downloadModel: (id: string) => void;
  cancelDownload: (id: string) => void;
  loadModel: (id: string) => void;
  createPrompt: (input: Omit<PromptTemplate, 'id' | 'builtin'>) => void;
  deletePrompt: (id: string) => void;
  updateSettings: (patch: Partial<ChatSettings>) => void;
  setLocalServer: (config: LocalServerConfig | null) => void;
  resetDemo: () => void;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<StudioState>(() => hydrateState());
  const stateRef = useRef(state);
  const applyState = useCallback((updater: (prev: StudioState) => StudioState) => {
    const next = updater(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  const [route, setRoute] = useState<ViewId>(() => readRoute());
  const [probe, setProbe] = useState<HardwareProbe>(PENDING_PROBE);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [composerDraft, setComposerDraft] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth > 1180,
  );
  const [generating, setGenerating] = useState<{ convId: string; messageId: string } | null>(null);
  const generationRef = useRef<Generation | null>(null);
  const modelTimers = useRef<Map<string, ModelTimer>>(new Map());

  const [systemDark, setSystemDark] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  const resolvedTheme: 'light' | 'dark' =
    state.settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : state.settings.theme;

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handle = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener('change', handle);
    return () => media.removeEventListener('change', handle);
  }, []);

  useEffect(() => {
    const onHashChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // The prototype still works in private windows with no storage.
      }
    }, 180);
    return () => window.clearTimeout(handle);
  }, [state]);

  // Flush the latest in-memory state when the page is hidden or reloaded,
  // so a quick theme toggle is not lost before the debounce fires.
  useEffect(() => {
    const flush = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stateRef.current));
      } catch {
        // ignore
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const navigate = useCallback((view: ViewId) => {
    setRoute(view);
    setSidebarOpen(false);
    if (window.location.hash !== `#/${view}`) {
      window.location.hash = `/${view}`;
    }
  }, []);

  const refreshProbe = useCallback(async () => {
    setProbe(PENDING_PROBE);
    const result = await probeHardware();
    setProbe(result);
  }, []);

  useEffect(() => {
    void refreshProbe();
  }, [refreshProbe]);

  const toast = useCallback((message: string, tone: ToastItem['tone'] = 'default') => {
    const id = makeMessageId();
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  const completeTimers = useCallback(() => {
    modelTimers.current.forEach((entry) => window.clearInterval(entry.timer));
    modelTimers.current.clear();
  }, []);

  useEffect(
    () => () => {
      completeTimers();
      if (generationRef.current?.timer) window.clearTimeout(generationRef.current.timer);
      if (generationRef.current?.abort) generationRef.current.abort.abort();
    },
    [completeTimers],
  );

  const beginGeneration = useCallback(
    (convId: string, sourcePrompt: string) => {
      const current = stateRef.current;
      const model = current.models.find((m) => m.id === current.activeModelId) ?? current.models[0];
      const conversation = current.conversations.find((c) => c.id === convId);
      const lastUser = [...(conversation?.messages ?? [])].reverse().find((m) => m.role === 'user');
      const promptContext = lastUser?.promptContext;
      const messageId = makeMessageId();
      const promptText = [
        current.settings.systemPrompt,
        ...(conversation?.messages.map((m) =>
          m.promptContext ? `${m.role}: ${m.content}\n\n${m.promptContext}` : `${m.role}: ${m.content}`,
        ) ?? []),
      ].join('\n');
      const promptTokens = estimateTokens(promptText) + 12;
      const placeholder: ChatMessage = {
        id: messageId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        pending: true,
      };

      applyState((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === convId
            ? { ...c, updatedAt: Date.now(), messages: [...c.messages, placeholder] }
            : c,
        ),
      }));

      const server = current.localServer;
      if (server?.useForChat) {
        // Real OpenAI-compatible streaming through the user's local service.
        // The API key and prompt stay between this browser and localhost.
        const apiMessages = [
          { role: 'system', content: current.settings.systemPrompt },
          ...(conversation?.messages ?? [])
            .filter((m) => m.content.trim().length > 0)
            .map((m) => ({
              role: m.role,
              content:
                m.role === 'user' && m.promptContext
                  ? `${m.content}\n\n${m.promptContext}`
                  : m.content,
            })),
        ];
        const generation: Generation = {
          convId,
          messageId,
          reply: '',
          index: 0,
          timer: null,
          modelId: model.id,
          tps: 0,
          ttft: 0,
          promptTokens,
          kind: 'local-server',
          abort: new AbortController(),
        };
        generationRef.current = generation;
        setGenerating({ convId, messageId });
        const controller = generation.abort as AbortController;

        const isCurrent = () => generationRef.current?.messageId === messageId;
        const patchAssistant = (patch: Partial<ChatMessage>) => {
          if (!isCurrent()) return;
          applyState((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id !== convId
                ? c
                : {
                    ...c,
                    updatedAt: Date.now(),
                    messages: c.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m)),
                  },
            ),
          }));
        };
        const finish = (
          content: string,
          usage?: { prompt_tokens?: number; completion_tokens?: number },
          metrics?: { tps: number; ttftMs: number },
        ) => {
          if (!isCurrent()) return;
          const promptTokenCount = usage?.prompt_tokens ?? promptTokens;
          const completionTokenCount = usage?.completion_tokens ?? estimateTokens(content);
          const stats: MessageStats = {
            promptTokens: promptTokenCount,
            completionTokens: Math.max(1, completionTokenCount),
            tps: metrics?.tps ?? (generation.tps > 0 ? generation.tps : 1),
            ttft: (metrics?.ttftMs ?? generation.ttft) / 1000,
            modelId: model.id,
          };
          generationRef.current = null;
          setGenerating(null);
          applyState((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id !== convId
                ? c
                : {
                    ...c,
                    updatedAt: Date.now(),
                    messages: c.messages.map((m) =>
                      m.id === messageId
                        ? { ...m, pending: false, content, stats }
                        : m,
                    ),
                  },
            ),
          }));
        };

        void (async () => {
          let content = '';
          let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;
          let firstTokenAt: number | null = null;
          const started = performance.now();
          let lastPaintAt = started;
          try {
            const endpoint = `${server.baseUrl.replace(/\/+$/, '')}/chat/completions`;
            const response = await fetch(endpoint, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(server.apiKey ? { Authorization: `Bearer ${server.apiKey}` } : {}),
              },
              body: JSON.stringify({
                model: server.modelId,
                messages: apiMessages,
                stream: true,
                temperature: current.settings.temperature,
                top_p: current.settings.topP,
                max_tokens: current.settings.maxTokens,
              }),
              signal: controller.signal,
            });
            if (!response.ok) {
              const detail = (await response.text().catch(() => '')).slice(0, 400);
              throw new Error(`HTTP ${response.status}${detail ? ` — ${detail}` : ''}`);
            }

            const contentType = response.headers.get('content-type') ?? '';
            if (contentType.includes('application/json')) {
              const data = (await response.json()) as {
                choices?: Array<{ message?: { content?: string } }>;
                usage?: { prompt_tokens?: number; completion_tokens?: number };
              };
              content = data.choices?.[0]?.message?.content ?? '';
              usage = data.usage;
              generation.ttft = performance.now() - started;
              const jsonTps =
                Math.max(1, estimateTokens(content)) /
                Math.max(0.001, (performance.now() - started) / 1000);
              generation.tps = jsonTps;
              patchAssistant({ content, pending: false });
              finish(content, usage, { tps: jsonTps, ttftMs: generation.ttft });
              return;
            }

            const reader = response.body?.getReader();
            if (!reader) throw new Error('The local server returned no response body.');
            const decoder = new TextDecoder();
            let buffer = '';
            const handleLine = (line: string) => {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) return;
              const data = trimmed.slice(5).trim();
              if (!data || data === '[DONE]') return;
              let payload: {
                choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
                usage?: { prompt_tokens?: number; completion_tokens?: number };
              };
              try {
                payload = JSON.parse(data) as typeof payload;
              } catch {
                return;
              }
              if (payload.usage) usage = payload.usage;
              const delta =
                payload.choices?.[0]?.delta?.content ?? payload.choices?.[0]?.message?.content ?? '';
              if (typeof delta !== 'string' || delta.length === 0) return;
              if (firstTokenAt === null) {
                firstTokenAt = performance.now();
                generation.ttft = firstTokenAt - started;
              }
              content += delta;
              const now = performance.now();
              if (now - lastPaintAt > 40) {
                generation.tps =
                  Math.max(1, estimateTokens(content)) /
                  Math.max(0.001, (now - (firstTokenAt ?? started)) / 1000);
                patchAssistant({ content, pending: true });
                lastPaintAt = now;
              }
            };

            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              let newlineIndex = buffer.indexOf('\n');
              while (newlineIndex !== -1) {
                handleLine(buffer.slice(0, newlineIndex));
                buffer = buffer.slice(newlineIndex + 1);
                newlineIndex = buffer.indexOf('\n');
              }
            }
            if (buffer.trim()) handleLine(buffer);
            content = content.trim() || '（本地服务返回了空回复）';
            const decodeMs = Math.max(1, performance.now() - (firstTokenAt ?? started));
            const completionTokenCount = usage?.completion_tokens ?? estimateTokens(content);
            const finalTps = Math.max(1, completionTokenCount) / (decodeMs / 1000);
            generation.tps = finalTps;
            patchAssistant({ content, pending: false });
            finish(content, usage, { tps: finalTps, ttftMs: generation.ttft });
          } catch (error) {
            if (controller.signal.aborted || !isCurrent()) return;
            const reason = error instanceof Error ? error.message : String(error);
            generationRef.current = null;
            setGenerating(null);
            applyState((prev) => ({
              ...prev,
              conversations: prev.conversations.map((c) =>
                c.id !== convId
                  ? c
                  : {
                      ...c,
                      updatedAt: Date.now(),
                      messages: c.messages.map((m) =>
                        m.id === messageId
                          ? {
                              ...m,
                              pending: false,
                              content: `**本地服务请求失败**\n\n${reason}\n\n请确认 LM Studio 的 Local Server 正在运行，并在「模型库 → LM Studio 本地服务」里检查地址和模型。`,
                            }
                          : m,
                      ),
                    },
              ),
            }));
            toast('本地服务请求失败', 'default');
          }
        })();
        return;
      }

      const reply = generateReply(sourcePrompt, promptContext);
      const generation: Generation = {
        convId,
        messageId,
        reply,
        index: 0,
        timer: null,
        modelId: model.id,
        tps: model.speedTps,
        ttft: model.firstTokenSec,
        promptTokens,
        kind: 'sim',
      };
      generationRef.current = generation;
      setGenerating({ convId, messageId });

      const chunk = Math.max(2, Math.ceil(reply.length / 68));

      const finish = () => {
        const active = generationRef.current;
        if (!active || active.messageId !== messageId) return;
        if (active.timer) window.clearTimeout(active.timer);
        generationRef.current = null;
        setGenerating(null);
        const stats: MessageStats = {
          promptTokens,
          completionTokens: estimateTokens(reply),
          tps: model.speedTps,
          ttft: model.firstTokenSec,
          modelId: model.id,
        };
        applyState((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id !== convId
              ? c
              : {
                  ...c,
                  updatedAt: Date.now(),
                  messages: c.messages.map((m) =>
                    m.id === messageId ? { ...m, pending: false, content: reply, stats } : m,
                  ),
                },
          ),
        }));
      };

      const tick = () => {
        const active = generationRef.current;
        if (!active || active.messageId !== messageId) return;
        active.index = Math.min(reply.length, active.index + chunk);
        const partial = reply.slice(0, active.index);
        applyState((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id !== convId
              ? c
              : {
                  ...c,
                  updatedAt: Date.now(),
                  messages: c.messages.map((m) =>
                    m.id === messageId ? { ...m, content: partial, pending: true } : m,
                  ),
                },
          ),
        }));
        if (active.index >= reply.length) finish();
        else active.timer = window.setTimeout(tick, 30);
      };

      generation.timer = window.setTimeout(tick, 360);
    },
    [applyState, toast],
  );

  const stopGeneration = useCallback(() => {
    const active = generationRef.current;
    if (!active) return;
    if (active.abort) active.abort.abort();
    if (active.timer) window.clearTimeout(active.timer);
    generationRef.current = null;
    setGenerating(null);
    const conversation = stateRef.current.conversations.find((c) => c.id === active.convId);
    const stored = conversation?.messages.find((m) => m.id === active.messageId);
    const partial =
      active.kind === 'local-server'
        ? stored?.content || '（生成已停止）'
        : active.reply.slice(0, active.index) || '（生成已停止）';
    const stats: MessageStats = {
      promptTokens: active.promptTokens,
      completionTokens: Math.max(1, estimateTokens(partial)),
      tps: active.tps || 1,
      ttft: active.ttft > 0 ? (active.kind === 'local-server' ? active.ttft / 1000 : active.ttft) : 0,
      modelId: active.modelId,
    };
    applyState((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id !== active.convId
          ? c
          : {
              ...c,
              updatedAt: Date.now(),
              messages: c.messages.map((m) =>
                m.id === active.messageId ? { ...m, pending: false, content: partial, stats } : m,
              ),
            },
      ),
    }));
  }, [applyState]);

  const sendMessage = useCallback(
    (raw: string, options?: SendMessageOptions) => {
      const trimmed = raw.trim();
      if (!trimmed || generationRef.current) return;
      const current = stateRef.current;
      const convId = current.activeConversationId;
      const conversation = current.conversations.find((c) => c.id === convId);
      if (!conversation) return;
      applyState((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id !== convId
            ? c
            : {
                ...c,
                title: c.title === '新对话' ? makeConversationTitle(trimmed) : c.title,
                updatedAt: Date.now(),
                messages: [
                  ...c.messages,
                  {
                    id: makeMessageId(),
                    role: 'user',
                    content: trimmed,
                    createdAt: Date.now(),
                    ...(options?.contextLabel ? { contextLabel: options.contextLabel } : {}),
                    ...(options?.promptContext ? { promptContext: options.promptContext } : {}),
                  },
                ],
              },
        ),
      }));
      setComposerDraft('');
      beginGeneration(convId, trimmed);
    },
    [applyState, beginGeneration],
  );

  const regenerate = useCallback(() => {
    if (generationRef.current) return;
    const current = stateRef.current;
    const conversation = current.conversations.find((c) => c.id === current.activeConversationId);
    if (!conversation) return;
    const lastAssistant = [...conversation.messages].reverse().find((m) => m.role === 'assistant' && !m.pending);
    if (!lastAssistant) return;
    const index = conversation.messages.findIndex((m) => m.id === lastAssistant.id);
    const lastUser = [...conversation.messages.slice(0, index)].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    applyState((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id !== conversation.id
          ? c
          : { ...c, updatedAt: Date.now(), messages: c.messages.slice(0, index) },
      ),
    }));
    beginGeneration(conversation.id, lastUser.content);
  }, [applyState, beginGeneration]);

  const newConversation = useCallback(
    (options?: {
      draft?: string;
      source?: ConversationSource;
      title?: string;
      collabSessionId?: string;
    }) => {
      if (generationRef.current) stopGeneration();
      const now = Date.now();
      const conversation: Conversation = {
        id: makeConversationId(),
        title: options?.title ?? '新对话',
        source: options?.source ?? 'studio',
        createdAt: now,
        updatedAt: now,
        messages: [],
        ...(options?.collabSessionId ? { collabSessionId: options.collabSessionId } : {}),
      };
      applyState((prev) => ({
        ...prev,
        conversations: [conversation, ...prev.conversations],
        activeConversationId: conversation.id,
      }));
      setComposerDraft(options?.draft ?? '');
      navigate('chat');
      return conversation.id;
    },
    [applyState, navigate, stopGeneration],
  );

  const selectConversation = useCallback(
    (id: string) => {
      // Switching threads finishes any in-flight answer in the old thread, so
      // its streaming state can never leak into the composer of another chat.
      if (generationRef.current && generationRef.current.convId !== id) stopGeneration();
      applyState((prev) =>
        prev.conversations.some((c) => c.id === id) ? { ...prev, activeConversationId: id } : prev,
      );
      navigate('chat');
    },
    [applyState, navigate, stopGeneration],
  );

  const activateConversation = useCallback(
    (id: string) => {
      applyState((prev) =>
        prev.conversations.some((c) => c.id === id) ? { ...prev, activeConversationId: id } : prev,
      );
    },
    [applyState],
  );

  const deleteConversation = useCallback(
    (id: string) => {
      if (generationRef.current?.convId === id) stopGeneration();
      applyState((prev) => {
        let conversations = prev.conversations.filter((c) => c.id !== id);
        if (conversations.length === 0) {
          const now = Date.now();
          conversations = [
            {
              id: makeConversationId(),
              title: '新对话',
              source: 'studio',
              createdAt: now,
              updatedAt: now,
              messages: [],
            },
          ];
        }
        const activeConversationId =
          prev.activeConversationId === id ? conversations[0].id : prev.activeConversationId;
        return { ...prev, conversations, activeConversationId };
      });
      toast('对话已删除');
    },
    [applyState, stopGeneration, toast],
  );

  const clearConversations = useCallback(() => {
    if (generationRef.current) stopGeneration();
    const now = Date.now();
    const conversation: Conversation = {
      id: makeConversationId(),
      title: '新对话',
      source: 'studio',
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    applyState((prev) => ({
      ...prev,
      conversations: [conversation],
      activeConversationId: conversation.id,
    }));
    setComposerDraft('');
    toast('已清空所有对话');
  }, [applyState, stopGeneration, toast]);

  const downloadModel = useCallback(
    (id: string) => {
      const model = stateRef.current.models.find((m) => m.id === id);
      if (!model || model.status !== 'available') return;
      applyState((prev) => ({
        ...prev,
        models: prev.models.map((m) =>
          m.id === id ? { ...m, status: 'downloading', progress: 0 } : m,
        ),
      }));
      let progress = 0;
      const timer = window.setInterval(() => {
        const latest = stateRef.current.models.find((m) => m.id === id);
        if (!latest || latest.status !== 'downloading') {
          window.clearInterval(timer);
          modelTimers.current.delete(id);
          return;
        }
        progress = Math.min(1, progress + 0.055 + Math.random() * 0.035);
        if (progress >= 1) {
          window.clearInterval(timer);
          modelTimers.current.delete(id);
          applyState((prev) => ({
            ...prev,
            models: prev.models.map((m) =>
              m.id === id ? { ...m, status: 'installed', progress: undefined } : m,
            ),
          }));
          toast(`${model.shortName} 已下载并校验`, 'success');
        } else {
          applyState((prev) => ({
            ...prev,
            models: prev.models.map((m) => (m.id === id ? { ...m, progress } : m)),
          }));
        }
      }, 140);
      modelTimers.current.set(id, { timer, kind: 'download' });
    },
    [applyState, toast],
  );

  const cancelDownload = useCallback(
    (id: string) => {
      const entry = modelTimers.current.get(id);
      if (entry) {
        window.clearInterval(entry.timer);
        modelTimers.current.delete(id);
      }
      applyState((prev) => ({
        ...prev,
        models: prev.models.map((m) =>
          m.id === id && m.status === 'downloading'
            ? { ...m, status: 'available', progress: undefined }
            : m,
        ),
      }));
      toast('已取消下载');
    },
    [applyState, toast],
  );

  const loadModel = useCallback(
    (id: string) => {
      const model = stateRef.current.models.find((m) => m.id === id);
      if (!model) return;
      if (model.status === 'loaded') {
        applyState((prev) => ({ ...prev, activeModelId: id }));
        return;
      }
      if (model.status !== 'installed') return;

      // A single model stays resident at a time. Stop any other in-flight load.
      for (const [otherId, entry] of [...modelTimers.current.entries()]) {
        if (entry.kind === 'load' && otherId !== id) {
          window.clearInterval(entry.timer);
          modelTimers.current.delete(otherId);
        }
      }

      applyState((prev) => ({
        ...prev,
        models: prev.models.map((m) => {
          if (m.id === id) return { ...m, status: 'loading', progress: 0 };
          if (m.status === 'loading') return { ...m, status: 'installed', progress: undefined };
          return m;
        }),
      }));

      let progress = 0;
      const timer = window.setInterval(() => {
        const latest = stateRef.current.models.find((m) => m.id === id);
        if (!latest || latest.status !== 'loading') {
          window.clearInterval(timer);
          modelTimers.current.delete(id);
          return;
        }
        progress = Math.min(1, progress + 0.06 + Math.random() * 0.045);
        if (progress >= 1) {
          window.clearInterval(timer);
          modelTimers.current.delete(id);
          applyState((prev) => ({
            ...prev,
            activeModelId: id,
            models: prev.models.map((m) => {
              if (m.id === id) return { ...m, status: 'loaded', progress: undefined };
              if (m.status === 'loaded') return { ...m, status: 'installed', progress: undefined };
              return m;
            }),
          }));
          toast(`${model.shortName} 已加载到 WebGPU`, 'success');
        } else {
          applyState((prev) => ({
            ...prev,
            models: prev.models.map((m) => (m.id === id ? { ...m, progress } : m)),
          }));
        }
      }, 140);
      modelTimers.current.set(id, { timer, kind: 'load' });
    },
    [applyState, toast],
  );

  const createPrompt = useCallback(
    (input: Omit<PromptTemplate, 'id' | 'builtin'>) => {
      const item: PromptTemplate = {
        ...input,
        id: `custom-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        builtin: false,
      };
      applyState((prev) => ({ ...prev, prompts: [item, ...prev.prompts] }));
      toast('提示词已保存', 'success');
    },
    [applyState, toast],
  );

  const deletePrompt = useCallback(
    (id: string) => {
      applyState((prev) => ({ ...prev, prompts: prev.prompts.filter((p) => p.id !== id) }));
      toast('提示词已删除');
    },
    [applyState, toast],
  );

  const updateSettings = useCallback(
    (patch: Partial<ChatSettings>) => {
      applyState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
    },
    [applyState],
  );

  const setLocalServer = useCallback(
    (config: LocalServerConfig | null) => {
      applyState((prev) => ({ ...prev, localServer: config }));
    },
    [applyState],
  );

  const resetDemo = useCallback(() => {
    completeTimers();
    if (generationRef.current?.timer) window.clearTimeout(generationRef.current.timer);
    if (generationRef.current?.abort) generationRef.current.abort.abort();
    generationRef.current = null;
    setGenerating(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    const seed = createSeedState();
    stateRef.current = seed;
    setState(seed);
    setComposerDraft('');
    setSettingsOpen(false);
    navigate('chat');
    toast('已重置为初始演示数据', 'success');
  }, [completeTimers, navigate, toast]);

  const activeConversation =
    state.conversations.find((c) => c.id === state.activeConversationId) ?? state.conversations[0];
  const activeModel =
    state.models.find((m) => m.id === state.activeModelId) ??
    state.models.find((m) => m.status === 'loaded') ??
    state.models[0];

  const value = useMemo<StudioContextValue>(
    () => ({
      route,
      navigate,
      state,
      activeConversation,
      activeModel,
      probe,
      refreshProbe,
      resolvedTheme,
      toasts,
      toast,
      generating,
      composerDraft,
      setComposerDraft,
      settingsOpen,
      setSettingsOpen,
      sidebarOpen,
      setSidebarOpen,
      inspectorOpen,
      setInspectorOpen,
      newConversation,
      selectConversation,
      activateConversation,
      deleteConversation,
      clearConversations,
      sendMessage,
      stopGeneration,
      regenerate,
      downloadModel,
      cancelDownload,
      loadModel,
      createPrompt,
      deletePrompt,
      updateSettings,
      setLocalServer,
      resetDemo,
    }),
    [
      route,
      navigate,
      state,
      activeConversation,
      activeModel,
      probe,
      refreshProbe,
      resolvedTheme,
      toasts,
      toast,
      generating,
      composerDraft,
      settingsOpen,
      sidebarOpen,
      inspectorOpen,
      newConversation,
      selectConversation,
      activateConversation,
      deleteConversation,
      clearConversations,
      sendMessage,
      stopGeneration,
      regenerate,
      downloadModel,
      cancelDownload,
      loadModel,
      createPrompt,
      deletePrompt,
      updateSettings,
      setLocalServer,
      resetDemo,
    ],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioContextValue {
  const context = useContext(StudioContext);
  if (!context) throw new Error('useStudio must be used inside StudioProvider');
  return context;
}
