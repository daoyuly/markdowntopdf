import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Routes, Route, Link, useLocation } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import Editor from './components/Editor'
import LoginModal from './components/LoginModal'
import RegisterModal from './components/RegisterModal'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import WasmDemo from './components/WasmDemo'
import IcpFilingLink from './components/IcpFilingLink'
import StatsPage from './pages/StatsPage'
import { trackStatEvent } from './services/analytics'
import { useAuthStore } from './stores/authStore'
import { useWatermarkStore } from './stores/watermarkStore'

function App() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const [showLoginModal, setShowLoginModal] = useState(false)
  const [showRegisterModal, setShowRegisterModal] = useState(false)

  useEffect(() => {
    document.title = t('meta.title')
    const description = document.querySelector('meta[name="description"]')
    if (description) {
      description.setAttribute('content', t('meta.description'))
    }
  }, [t, i18n.resolvedLanguage])

  useEffect(() => {
    if (location.pathname !== '/stats') {
      trackStatEvent('page_view', location.pathname)
    }
  }, [location.pathname])

  const isLoggedIn = useAuthStore((state) => state.isLoggedIn)
  const userName = useAuthStore((state) => state.user?.name ?? null)

  useEffect(() => {
    useWatermarkStore
      .getState()
      .syncUserDefault(isLoggedIn && userName ? userName : null)
  }, [isLoggedIn, userName])

  const handleSwitchToRegister = () => {
    setShowLoginModal(false)
    setShowRegisterModal(true)
  }

  const handleSwitchToLogin = () => {
    setShowRegisterModal(false)
    setShowLoginModal(true)
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/wasm-demo" element={<WasmDemo />} />
      <Route path="/stats" element={<StatsPage />} />
      <Route path="/" element={
        <div className="flex h-screen flex-col bg-gray-100 overflow-hidden">
          {/* <Navigation /> */}
          <div className="flex-1 flex min-h-0">
            <Sidebar onLoginClick={() => setShowLoginModal(true)} />
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <Editor />
            </div>
          </div>
          <footer className="bg-white border-t border-gray-200 py-1.5 text-center">
            <div className="flex items-center justify-center gap-2">
              <IcpFilingLink />
              <span className="text-gray-300" aria-hidden="true">·</span>
              <Link
                to="/stats"
                className="text-xs text-gray-500 transition-colors hover:text-gray-700 hover:underline"
              >
                {t('stats.link')}
              </Link>
            </div>
          </footer>
          {showLoginModal && (
            <LoginModal 
              onClose={() => setShowLoginModal(false)} 
              onSwitchToRegister={handleSwitchToRegister}
            />
          )}
          {showRegisterModal && (
            <RegisterModal 
              onClose={() => setShowRegisterModal(false)} 
              onSwitchToLogin={handleSwitchToLogin}
            />
          )}
        </div>
      } />
    </Routes>
  )
}

export default App 
