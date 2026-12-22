export type ViewId = 'chat' | 'models' | 'prompts' | 'developer' | 'onboarding';
export type ThemeMode = 'light' | 'dark' | 'system';
export type ModelStatus = 'available' | 'downloading' | 'installed' | 'loading' | 'loaded';
export type ModelTone = 'clay' | 'sky' | 'moss' | 'gold' | 'plum';
export type ConversationSource = 'studio' | 'sidepanel' | 'collab';

export interface ModelInfo {
  id: string;
  name: string;
  shortName: string;
  author: string;
  glyph: string;
  tone: ModelTone;
  params: string;
  quant: string;
  sizeGb: number;
  ctxLabel: string;
  ctxTokens: number;
  vramGb: number;
  license: string;
  description: string;
  strengths: string[];
  fit: 3 | 4;
  recommended?: boolean;
  status: ModelStatus;
  progress?: number;
  speedTps: number;
  firstTokenSec: number;
}

export interface MessageStats {
  promptTokens: number;
  completionTokens: number;
  tps: number;
  ttft: number;
  modelId: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  stats?: MessageStats;
  pending?: boolean;
  contextLabel?: string;
  /** Hidden context sent to the model but not rendered as part of the bubble. */
  promptContext?: string;
}

export interface Conversation {
  id: string;
  title: string;
  source: ConversationSource;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  /** Editor collaboration session that created this thread (when source === 'collab'). */
  collabSessionId?: string;
}

export interface PromptTemplate {
  id: string;
  title: string;
  description: string;
  content: string;
  tag: string;
  featured?: boolean;
  builtin?: boolean;
}

export interface LocalServerConfig {
  baseUrl: string;
  modelId: string;
  apiKey?: string;
  useForChat: boolean;
}

export interface SendMessageOptions {
  contextLabel?: string;
  promptContext?: string;
}

export interface ChatSettings {
  theme: ThemeMode;
  systemPrompt: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  jsonMode: boolean;
}

export interface StudioState {
  version: 1;
  conversations: Conversation[];
  activeConversationId: string;
  activeModelId: string;
  models: ModelInfo[];
  prompts: PromptTemplate[];
  settings: ChatSettings;
  localServer?: LocalServerConfig | null;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'default' | 'success';
}

export type PromptApiState =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable'
  | 'no-api'
  | 'error'
  | 'pending';

export interface HardwareProbe {
  status: 'pending' | 'done';
  webgpu: boolean;
  adapterLabel: string;
  maxBufferSizeGb: number | null;
  deviceMemoryGb: number | null;
  storageQuotaGb: number | null;
  storageUsageGb: number | null;
  promptApi: PromptApiState;
  promptDetail: string;
  probedAt: number;
}
