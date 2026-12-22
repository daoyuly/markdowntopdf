import {
  ChevronRight,
  Menu,
  Moon,
  Settings,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { useStudio } from '../store';
import type { ViewId } from '../types';

const LABELS: Partial<Record<ViewId, string>> = {
  chat: '对话',
  models: '模型库',
  prompts: '提示词',
  developer: '开发者',
};

export function TopBar() {
  const {
    route,
    navigate,
    resolvedTheme,
    updateSettings,
    setSidebarOpen,
    inspectorOpen,
    setInspectorOpen,
    setSettingsOpen,
    probe,
  } = useStudio();

  const toggleTheme = () => updateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' });

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="icon-btn mobile-menu-btn"
          aria-label="打开侧栏"
          onClick={() => setSidebarOpen(true)}
        >
          <Menu size={18} />
        </button>
        <nav className="crumbs" aria-label="面包屑">
          <button type="button" className="crumbs-root" onClick={() => navigate('chat')}>
            web-lmstudio
          </button>
          <ChevronRight size={12} />
          <span className="crumbs-current">{LABELS[route] ?? '工作台'}</span>
        </nav>
      </div>
      <div className="topbar-right">
        <span className="prototype-chip" title="web-lmstudio Beta · 可连接 LM Studio 本地服务进行真实对话">
          BETA
        </span>
        <span className="local-chip" title="所有推理与记录默认留在这台设备上">
          <span className={`dot ${probe.status === 'done' && !probe.webgpu ? 'dot-warn' : 'dot-ok'}`} />
          本机运行
        </span>
        <button
          type="button"
          className="top-action-btn"
          aria-pressed={inspectorOpen}
          onClick={() => setInspectorOpen((open) => !open)}
        >
          <SlidersHorizontal size={15} />
          <span>检查器</span>
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={resolvedTheme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          onClick={toggleTheme}
        >
          {resolvedTheme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="打开设置"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings size={17} />
        </button>
      </div>
    </header>
  );
}
