import type { ChatMessage, Conversation, HardwareProbe, ModelInfo } from '../types';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

export function formatGb(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (value >= 100) return `${Math.round(value)} GB`;
  return `${value.toFixed(digits)} GB`;
}

export function formatClock(timestamp: number): string {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(timestamp);
}

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function formatDateTime(timestamp: number, now = Date.now()): string {
  const dayDiff = Math.round((startOfDay(now) - startOfDay(timestamp)) / 86_400_000);
  const clock = formatClock(timestamp);
  if (dayDiff <= 0) return `今天 ${clock}`;
  if (dayDiff === 1) return `昨天 ${clock}`;
  const date = new Date(timestamp);
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${clock}`;
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 2 * 86_400_000) return '昨天';
  const date = new Date(timestamp);
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cjk = (text.match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length;
  const rest = text.replace(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ').trim();
  const latinWords = rest ? rest.split(/\s+/).length : 0;
  return Math.max(1, Math.ceil(cjk * 0.92 + latinWords * 1.25));
}

export function contextUsedTokens(conversation: Conversation, systemPrompt: string): number {
  const stats = [...conversation.messages].reverse().find((m) => m.stats)?.stats;
  if (stats) return stats.promptTokens + stats.completionTokens;
  const text = [
    `system: ${systemPrompt}`,
    ...conversation.messages.map((m) => `${m.role}: ${m.content}`),
  ].join('\n');
  return estimateTokens(text);
}

export function makeConversationTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '新对话';
  const trimmed = clean.length > 24 ? `${clean.slice(0, 24).trim()}…` : clean;
  return trimmed.replace(/[，。；：、,.!?！？]+$/g, '');
}

export function makeMessageId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function makeConversationId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return `conv-${crypto.randomUUID()}`;
  return `conv-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function preview(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max).trim()}…` : clean;
}

export function getLatestStats(messages: ChatMessage[]) {
  return [...messages].reverse().find((m) => m.stats)?.stats ?? null;
}

export function sumInstalledSize(models: ModelInfo[]): number {
  return models
    .filter((m) => m.status === 'installed' || m.status === 'loaded' || m.status === 'downloading' || m.status === 'loading')
    .reduce((total, m) => total + m.sizeGb * (m.status === 'downloading' ? (m.progress ?? 0) : 1), 0);
}

export function promptApiLabel(probe: HardwareProbe): string {
  if (probe.status === 'pending') return '检测中';
  switch (probe.promptApi) {
    case 'available':
      return '可用';
    case 'downloadable':
      return '可下载';
    case 'downloading':
      return '准备中';
    case 'unavailable':
      return '这台设备暂不支持';
    case 'no-api':
      return '当前浏览器未提供';
    case 'error':
      return '未就绪';
    default:
      return '检测中';
  }
}

export function promptApiAvailable(probe: HardwareProbe): boolean {
  return probe.promptApi === 'available' || probe.promptApi === 'downloadable' || probe.promptApi === 'downloading';
}

export function fitLabel(fit: 3 | 4): string {
  return fit === 4 ? '很合适' : '可以运行';
}

export function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(2)} s`;
  return `${Math.floor(seconds / 60)} 分 ${Math.round(seconds % 60)} 秒`;
}
