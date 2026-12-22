import type { HardwareProbe, PromptApiState } from '../types';

export const PENDING_PROBE: HardwareProbe = {
  status: 'pending',
  webgpu: false,
  adapterLabel: '正在检查…',
  maxBufferSizeGb: null,
  deviceMemoryGb: null,
  storageQuotaGb: null,
  storageUsageGb: null,
  promptApi: 'pending',
  promptDetail: '正在向 Chrome 询问内置 AI 的可用性',
  probedAt: 0,
};

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

type NavigatorWithAI = Navigator & {
  gpu?: {
    requestAdapter?: () => Promise<unknown | null>;
  };
  deviceMemory?: number;
};

type AdapterLike = {
  info?: { vendor?: string; architecture?: string; description?: string; device?: string };
  limits?: { maxBufferSize?: number };
  requestAdapterInfo?: () => Promise<{ vendor?: string; architecture?: string; description?: string }>;
};

export async function probeHardware(): Promise<HardwareProbe> {
  const nav = navigator as NavigatorWithAI;
  let webgpu = false;
  let adapterLabel = '没有检测到可用的 WebGPU 适配器';
  let maxBufferSizeGb: number | null = null;

  try {
    const adapter = (await nav.gpu?.requestAdapter?.()) as AdapterLike | null | undefined;
    if (adapter) {
      webgpu = true;
      const info =
        adapter.info ??
        (adapter.requestAdapterInfo ? await adapter.requestAdapterInfo().catch(() => null) : null);
      adapterLabel =
        [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' · ') ||
        'WebGPU 适配器就绪';
      if (adapter.limits?.maxBufferSize) {
        maxBufferSizeGb = round(adapter.limits.maxBufferSize / 1024 ** 3, 1);
      }
    }
  } catch {
    webgpu = false;
    adapterLabel = '浏览器阻止了 WebGPU 探测';
  }

  let promptApi: PromptApiState = 'no-api';
  let promptDetail = '这个 Chrome 没有暴露 Prompt API';
  try {
    const languageModel = (window as unknown as { LanguageModel?: { availability?: () => Promise<string> } }).LanguageModel;
    if (languageModel?.availability) {
      const state = await languageModel.availability();
      if (
        state === 'available' ||
        state === 'downloadable' ||
        state === 'downloading' ||
        state === 'unavailable'
      ) {
        promptApi = state;
      } else {
        promptApi = 'unavailable';
        promptDetail = `Chrome 返回状态：${state}`;
      }
      promptDetail = {
        available: 'Gemini Nano 已在这台设备就绪，无需下载',
        downloadable: '需要由 Chrome 下载模型后才能使用',
        downloading: 'Chrome 正在后台准备模型',
        unavailable: 'Chrome 判断这台设备暂不满足内置 AI 的要求',
      }[promptApi];
    } else {
      promptApi = 'no-api';
    }
  } catch {
    promptApi = 'error';
    promptDetail = '检查内置 AI 时浏览器返回了错误';
  }

  let storageQuotaGb: number | null = null;
  let storageUsageGb: number | null = null;
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota) storageQuotaGb = round(estimate.quota / 1024 ** 3, 1);
    if (estimate?.usage !== undefined) storageUsageGb = round(estimate.usage / 1024 ** 3, 2);
  } catch {
    // Storage estimates are best-effort only.
  }

  return {
    status: 'done',
    webgpu,
    adapterLabel,
    maxBufferSizeGb,
    deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    storageQuotaGb,
    storageUsageGb,
    promptApi,
    promptDetail,
    probedAt: Date.now(),
  };
}
