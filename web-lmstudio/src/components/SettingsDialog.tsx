import { useState } from 'react';
import {
  Download,
  Laptop,
  Moon,
  RotateCcw,
  Sun,
  Trash2,
  Compass,
} from 'lucide-react';
import { useStudio } from '../store';
import { Modal } from './Modal';
import { formatDateTime, sumInstalledSize } from '../lib/format';
import type { ThemeMode } from '../types';

const THEMES: { id: ThemeMode; label: string; hint: string; icon: typeof Sun }[] = [
  { id: 'light', label: '浅色', hint: '纸与墨', icon: Sun },
  { id: 'dark', label: '深色', hint: '夜间专注', icon: Moon },
  { id: 'system', label: '跟随系统', hint: '随 Chrome 切换', icon: Laptop },
];

export function SettingsDialog() {
  const {
    settingsOpen,
    setSettingsOpen,
    state,
    updateSettings,
    clearConversations,
    resetDemo,
    navigate,
    toast,
  } = useStudio();
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const cacheSize = sumInstalledSize(state.models);
  const installedCount = state.models.filter((m) => m.status === 'installed' || m.status === 'loaded').length;

  const close = () => {
    setConfirmClear(false);
    setConfirmReset(false);
    setSettingsOpen(false);
  };

  const exportData = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const date = new Date();
    const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(
      date.getDate(),
    ).padStart(2, '0')}`;
    anchor.href = url;
    anchor.download = `web-lmstudio-export-${stamp}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    toast('已导出本地数据', 'success');
  };

  return (
    <Modal open={settingsOpen} onClose={close} eyebrow="PREFERENCES" title="设置与本地数据" width={620}>
      <div className="settings">
        <section className="settings-section">
          <div className="settings-section-head">
            <h3>外观</h3>
            <span>只影响界面，不影响模型输出。</span>
          </div>
          <div className="theme-options" role="radiogroup" aria-label="主题">
            {THEMES.map((theme) => {
              const Icon = theme.icon;
              const selected = state.settings.theme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`theme-option ${selected ? 'is-active' : ''}`}
                  onClick={() => updateSettings({ theme: theme.id })}
                >
                  <Icon size={17} />
                  <span>
                    <strong>{theme.label}</strong>
                    <small>{theme.hint}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section-head">
            <h3>本地数据</h3>
            <span>全部留在这个浏览器里。</span>
          </div>
          <div className="settings-data-row">
            <div>
              <strong>{state.conversations.length} 段对话</strong>
              <span>最后更新 {formatDateTime(Date.now())}</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={exportData}>
              <Download size={14} />
              导出全部数据
            </button>
          </div>
          <div className="settings-data-row">
            <div>
              <strong>{installedCount} 个模型 · {cacheSize.toFixed(2)} GB 权重</strong>
              <span>缓存可在模型库中下载与替换</span>
            </div>
            <span className="settings-muted">模型缓存由浏览器管理</span>
          </div>
          <div className="settings-action-list">
            {confirmClear ? (
              <div className="confirm-row">
                <span>清空后会只留下一段空白对话，且不可恢复。</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setConfirmClear(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    clearConversations();
                    setConfirmClear(false);
                    close();
                  }}
                >
                  确认清空
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="settings-row-action"
                onClick={() => {
                  setConfirmClear(true);
                  setConfirmReset(false);
                }}
              >
                <Trash2 size={15} />
                <span>
                  <strong>清空所有对话</strong>
                  <small>保留模型、提示词与设置。</small>
                </span>
              </button>
            )}
            {confirmReset ? (
              <div className="confirm-row">
                <span>重开会恢复初始演示对话、模型状态和设置。</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setConfirmReset(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    resetDemo();
                    setConfirmReset(false);
                  }}
                >
                  确认重置
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="settings-row-action"
                onClick={() => {
                  setConfirmReset(true);
                  setConfirmClear(false);
                }}
              >
                <RotateCcw size={15} />
                <span>
                  <strong>重置整个原型</strong>
                  <small>回到种子数据，方便再次演示。</small>
                </span>
              </button>
            )}
            <button
              type="button"
              className="settings-row-action"
              onClick={() => {
                setSettingsOpen(false);
                navigate('onboarding');
              }}
            >
              <Compass size={15} />
              <span>
                <strong>重新查看使用引导</strong>
                <small>三步：检查设备、选模型、开始对话。</small>
              </span>
            </button>
          </div>
        </section>

        <section className="settings-about">
          <span className="eyebrow">ABOUT THIS PROTOTYPE</span>
          <p>
            web-lmstudio 是一份「Chrome 版 LM Studio」的产品与架构设计。这个界面是可交互的
            原型：聊天回复、下载与加载都是演示模拟，<strong>不会真正调用本地模型</strong>。
            硬件检测则调用了浏览器真实的 WebGPU、Storage 与 Prompt API。
          </p>
        </section>
      </div>
    </Modal>
  );
}
