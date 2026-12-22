import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'
// 导入 i18n 配置
import { i18nReady } from './i18n'
import { registerOfflineSupport } from './services/offline'
import { applyFontScale, useFontScaleStore } from './stores/fontScaleStore'

// Restore the saved text-scale preference before the first paint.
applyFontScale(useFontScaleStore.getState().scale)

const renderApp = () => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </React.StrictMode>,
  )
}

// English / Chinese resources are bundled; other languages are fetched on
// demand. Wait for the initial locale so the first frame is never untranslated.
void i18nReady
  .catch((error) => {
    console.error('Failed to load the initial language bundle:', error)
  })
  .finally(() => {
    renderApp()
    registerOfflineSupport()
  })

