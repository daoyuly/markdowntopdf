import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Routes, Route, Navigate, Link, useLocation } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import SiteFooter from './components/SiteFooter'
import OfflineBanner from './components/OfflineBanner'
import './pages/Guide.css'
import AboutPage from './pages/AboutPage'
import HelpPage from './pages/HelpPage'
import TermsPage from './pages/TermsPage'
import PrivacyPage from './pages/PrivacyPage'
import { trackBaiduPageview, trackStatEvent } from './services/analytics'
import { useAuthStore } from './stores/authStore'
import { useWatermarkStore } from './stores/watermarkStore'
import { usePageSeo } from './seo/usePageSeo'
import { SHOW_SITE_STATS } from './config/features'
import { initializeSheetStore } from './stores/sheetStore'
import LazyLoadBoundary from './components/LazyLoadBoundary'
import { useTranslation } from 'react-i18next'

const ShareReceiver = lazy(() => import('./pages/ShareReceiver'))
const Editor = lazy(() => import('./components/Editor'))
const LoginPage = lazy(() => import('./pages/LoginPage'))
const RegisterPage = lazy(() => import('./pages/RegisterPage'))
const StatsPage = lazy(() => import('./pages/StatsPage'))
const WasmDemo = lazy(() => import('./components/WasmDemo'))
const LoginModal = lazy(() => import('./components/LoginModal'))
const RegisterModal = lazy(() => import('./components/RegisterModal'))
const SheetsPage = lazy(() => import('./pages/SheetsPage'))
const SheetEditorPage = lazy(() => import('./pages/SheetEditorPage'))

const Spinner = () => (
  <div
    className="h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent"
    role="status"
    aria-label="Loading"
  />
)

const PageLoading = () => (
  <div className="min-h-screen bg-gray-50 flex items-center justify-center">
    <Spinner />
  </div>
)

const EditorLoading = () => (
  <div className="flex-1 bg-white flex items-center justify-center min-h-0">
    <Spinner />
  </div>
)

const SheetRouteLoadError = () => {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gray-50 p-6 text-center">
      <p role="alert" className="max-w-md text-sm text-gray-700">
        {t('sheets.loadUnavailable')}
      </p>
      <Link to="/sheets" className="text-sm text-blue-600 underline">
        {t('sheets.backToList')}
      </Link>
    </div>
  )
}

function App() {
  const location = useLocation()
  usePageSeo()
  useEffect(() => {
    void initializeSheetStore()
  }, [])
  useEffect(() => {
    document.getElementById('boot-screen')?.remove()
  }, [])
  const [showLoginModal, setShowLoginModal] = useState(false)
  const [showRegisterModal, setShowRegisterModal] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)

  // Keep the import notice alive after replacing the link with the editor URL.
  const [openedShare] = useState(() => location.pathname.startsWith('/s/'))
  const lastTrackedLocation = useRef<string | null>(null)
  useEffect(() => {
    const currentLocation = `${location.pathname}${location.search}`
    if (lastTrackedLocation.current === currentLocation) return
    lastTrackedLocation.current = currentLocation
    if (location.pathname !== '/stats' && !location.pathname.startsWith('/s/')) {
      trackStatEvent('page_view', location.pathname)
      trackBaiduPageview(currentLocation)
    }
  }, [location.pathname, location.search])

  const isLoggedIn = useAuthStore((state) => state.isLoggedIn)
  const userName = useAuthStore((state) => state.user?.name ?? null)

  useEffect(() => {
    useWatermarkStore
      .getState()
      .syncUserDefault(isLoggedIn && userName ? userName : null)
  }, [isLoggedIn, userName])

  useEffect(() => {
    if (!sidebarOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [sidebarOpen])

  useEffect(() => {
    const desktopQuery = window.matchMedia('(min-width: 1024px)')
    const handleBreakpointChange = () => {
      if (desktopQuery.matches) setSidebarOpen(false)
    }
    desktopQuery.addEventListener('change', handleBreakpointChange)
    return () => desktopQuery.removeEventListener('change', handleBreakpointChange)
  }, [])

  const handleSwitchToRegister = () => {
    setShowLoginModal(false)
    setShowRegisterModal(true)
  }

  const handleSwitchToLogin = () => {
    setShowRegisterModal(false)
    setShowLoginModal(true)
  }

  return (
    <>
      <Suspense fallback={<PageLoading />}>
        {(openedShare || location.pathname.startsWith('/s/')) && <ShareReceiver />}
        <Routes>
      <Route path="/s/*" element={null} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/wasm-demo" element={<WasmDemo />} />
      <Route
        path="/stats"
        element={SHOW_SITE_STATS ? <StatsPage /> : <Navigate to="/" replace />}
      />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/help" element={<HelpPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/sheets" element={<SheetsPage />} />
      <Route
        path="/sheets/:sheetId"
        element={
          <LazyLoadBoundary key={location.pathname} fallback={<SheetRouteLoadError />}>
            <SheetEditorPage />
          </LazyLoadBoundary>
        }
      />
      <Route path="/" element={
        <div className="app-height flex flex-col bg-gray-100 overflow-hidden">
          {/* <Navigation /> */}
          <div className="flex-1 flex min-h-0">
            <Sidebar
              isOpen={sidebarOpen}
              onClose={() => setSidebarOpen(false)}
              onLoginClick={() => setShowLoginModal(true)}
            />
            <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <Suspense fallback={<EditorLoading />}>
                <Editor sidebarOpen={sidebarOpen} onOpenSidebar={() => setSidebarOpen(true)} />
              </Suspense>
            </main>
          </div>
          <SiteFooter />
          {showLoginModal && (
            <Suspense fallback={null}>
              <LoginModal 
                onClose={() => setShowLoginModal(false)} 
                onSwitchToRegister={handleSwitchToRegister}
              />
            </Suspense>
          )}
          {showRegisterModal && (
            <Suspense fallback={null}>
              <RegisterModal 
                onClose={() => setShowRegisterModal(false)} 
                onSwitchToLogin={handleSwitchToLogin}
              />
            </Suspense>
          )}
        </div>
      } />
        </Routes>
      </Suspense>
      <OfflineBanner />
    </>
  )
}

export default App 
