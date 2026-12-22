import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter/index.css';
import '@fontsource/instrument-serif/400.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import './styles/base.css';
import './styles/studio.css';
import './styles/onboarding.css';
import App from './App';
import { StudioProvider } from './store';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <StudioProvider>
    <App />
  </StudioProvider>,
);
