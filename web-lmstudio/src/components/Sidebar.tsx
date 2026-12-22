import { useMemo, useState } from 'react';
import {
  Braces,
  LibraryBig,
  MessageSquare,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useStudio } from '../store';
import { formatRelativeTime, sumInstalledSize } from '../lib/format';
import type { ViewId } from '../types';
import { Wordmark } from './Wordmark';
import { isDesignPreview } from '../lib/beta';

const NAV: { id: ViewId; label: string; icon: typeof MessageSquare }[] = [
  { id: 'chat', label: '对话', icon: MessageSquare },
  { id: 'models', label: '模型库', icon: LibraryBig },
  { id: 'prompts', label: '提示词', icon: Sparkles },
  { id: 'developer', label: '开发者', icon: Braces },
];

export function Sidebar() {
  const {
    route,
    navigate,
    state,
    activeConversation,
    selectConversation,
    deleteConversation,
    newConversation,
    sidebarOpen,
    setSidebarOpen,
    setSettingsOpen,
  } = useStudio();
  const [query, setQuery] = useState('');
  const designPreview = isDesignPreview();

  const installedCount = state.models.filter(
    (m) => m.status === 'installed' || m.status === 'loaded',
  ).length;
  const cacheSize = sumInstalledSize(state.models);
  const sorted = useMemo(
    () => [...state.conversations].sort((a, b) => b.updatedAt - a.updatedAt),
    [state.conversations],
  );
  const filtered = sorted.filter((c) =>
    query.trim() ? c.title.toLowerCase().includes(query.trim().toLowerCase()) : true,
  );

  const go = (view: ViewId) => {
    navigate(view);
    setSidebarOpen(false);
  };

  return (
    <>
      {sidebarOpen && (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="关闭侧栏"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={`sidebar ${sidebarOpen ? 'is-open' : ''}`}>
        <div className="sidebar-head">
          <button
            type="button"
            className="brand-button"
            onClick={() => go('chat')}
            aria-label="web-lmstudio 对话首页"
          >
            <Wordmark />
            <span className="brand-sub">LM STUDIO FOR CHROME</span>
          </button>
          <button
            type="button"
            className="icon-btn sidebar-close-mobile"
            aria-label="收起侧栏"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <button type="button" className="new-chat-btn" onClick={() => newConversation()}>
          <span className="new-chat-plus">
            <Plus size={16} />
          </span>
          <span>新建对话</span>
          <span className="new-chat-shortcut">N</span>
        </button>

        <nav className="side-nav" aria-label="主要导航">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${active ? 'is-active' : ''}`}
                onClick={() => go(item.id)}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={16} strokeWidth={1.8} />
                <span>{item.label}</span>
                {item.id === 'models' && designPreview && <span className="nav-count">{installedCount}</span>}
                {active && <span className="nav-active-mark" aria-hidden="true" />}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-history">
          <div className="sidebar-label-row">
            <span className="eyebrow">最近对话</span>
            <span className="history-count">{state.conversations.length}</span>
          </div>
          <label className="sidebar-search">
            <Search size={13} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索对话"
              aria-label="搜索对话"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="清除搜索">
                <X size={12} />
              </button>
            )}
          </label>
          <div className="conversation-list">
            {filtered.map((conversation) => {
              const active = conversation.id === activeConversation.id;
              return (
                <div key={conversation.id} className={`conversation-item ${active ? 'is-active' : ''}`}>
                  <button
                    type="button"
                    className="conversation-main"
                    onClick={() => {
                      selectConversation(conversation.id);
                      setSidebarOpen(false);
                    }}
                  >
                    <span className="conversation-title">{conversation.title}</span>
                    <span className="conversation-time">
                      {formatRelativeTime(conversation.updatedAt)}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="conversation-delete"
                    aria-label={`删除对话：${conversation.title}`}
                    onClick={() => deleteConversation(conversation.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <p className="conversation-empty">没有匹配的对话。换个词试试。</p>
            )}
          </div>
        </div>

        <div className="sidebar-foot">
          <div className="cache-card">
            <div className="cache-line">
              <span className="eyebrow">LOCAL CACHE</span>
              <span className="cache-size">{cacheSize.toFixed(2)} GB</span>
            </div>
            <div className="meter meter-small" aria-hidden="true">
              <span style={{ width: `${Math.min(100, (cacheSize / 12) * 100)}%` }} />
            </div>
            <p>{designPreview ? '模型权重只保存在这个浏览器里。' : 'Beta 阶段模型缓存为演示数据。'}</p>
          </div>
          <div className="sidebar-foot-actions">
            <button type="button" className="text-btn" onClick={() => setSettingsOpen(true)}>
              <Settings size={14} />
              设置
            </button>
            <button type="button" className="text-btn" onClick={() => go('onboarding')}>
              <Sparkles size={14} />
              使用引导
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
