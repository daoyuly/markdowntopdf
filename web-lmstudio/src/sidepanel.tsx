import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter/index.css';
import '@fontsource/instrument-serif/400.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import './styles/base.css';
import './styles/studio.css';
import './styles/sidepanel.css';
import { SidePanelApp } from './SidePanelApp';
import { StudioProvider } from './store';

const isExtension = Boolean((window as unknown as { chrome?: { runtime?: { id?: string } } }).chrome?.runtime?.id);
const isEmbedded =
  isExtension || new URLSearchParams(window.location.search).has('embedded');
if (isEmbedded) document.documentElement.classList.add('embedded');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <StudioProvider>
    <SidePanelApp />
  </StudioProvider>,
);
