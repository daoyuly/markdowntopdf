import { useEffect } from 'react';
import { useStudio } from './store';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { Inspector } from './components/Inspector';
import { SettingsDialog } from './components/SettingsDialog';
import { ToastRegion } from './components/ToastRegion';
import { ChatView } from './views/ChatView';
import { ModelsView } from './views/ModelsView';
import { PromptsView } from './views/PromptsView';
import { DeveloperView } from './views/DeveloperView';
import { OnboardingView } from './views/OnboardingView';

export default function App() {
  const {
    route,
    newConversation,
    settingsOpen,
    inspectorOpen,
    setInspectorOpen,
  } = useStudio();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (typing || settingsOpen) return;
      if (event.key.toLowerCase() === 'n' && route !== 'onboarding') {
        event.preventDefault();
        newConversation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [newConversation, route, settingsOpen]);

  if (route === 'onboarding') {
    return (
      <>
        <OnboardingView />
        <SettingsDialog />
        <ToastRegion />
      </>
    );
  }

  return (
    <div className="studio-root">
      <Sidebar />
      <div className="workspace">
        <TopBar />
        <div className="workspace-body">
          <main className="views">
            {route === 'chat' && <ChatView />}
            {route === 'models' && <ModelsView />}
            {route === 'prompts' && <PromptsView />}
            {route === 'developer' && <DeveloperView />}
          </main>
          <Inspector />
        </div>
      </div>
      {inspectorOpen && (
        <button
          type="button"
          className="inspector-scrim"
          aria-label="关闭检查器"
          onClick={() => setInspectorOpen(false)}
        />
      )}
      <SettingsDialog />
      <ToastRegion />
    </div>
  );
}
