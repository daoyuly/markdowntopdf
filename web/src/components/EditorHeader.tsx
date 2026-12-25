import { MountainMark } from './EditorLayout'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Check, Download, LogIn, BookOpen, MoreHorizontal, Upload, Loader2, Stamp, Share2 } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { useEditorStore } from '../stores/editorStore'
import { useWatermarkStore } from '../stores/watermarkStore'
import './ShanyeHeader.css'
import ShareDialog from './ShareDialog'
import { formatClockTime } from '../utils/localDocuments'
import { trackStatEvent } from '../services/analytics'
import { Link } from 'react-router-dom'
import LanguageSwitcher from './LanguageSwitcher'
import WatermarkSettingsModal from './WatermarkSettingsModal'

const isMarkdownFile = (file: File) =>
  file.type === 'text/markdown' ||
  file.type === 'text/plain' ||
  /\.(md|markdown|txt)$/i.test(file.name)

interface EditorHeaderProps {
  views?: React.ReactNode
  sidebarOpen: boolean
  onOpenSidebar: () => void
}

const EditorHeader = ({ sidebarOpen, onOpenSidebar, views }: EditorHeaderProps) => {
  const { t } = useTranslation()
  const { isLoggedIn } = useAuthStore()
  const {
    content,
    documentName,
    saveStatus,
    savedAt,
    saveError,
    addDocument,
  } = useEditorStore()
  const watermarkEnabled = useWatermarkStore((s) => s.enabled)
  const [isExporting, setIsExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shareId, setShareId] = useState<string | null>(null)
  const [showWatermarkModal, setShowWatermarkModal] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const moreRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!moreOpen) return
    const dismiss = (event: Event) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setMoreOpen(false)
      moreRef.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [moreOpen])

  const saveErrorText =
    saveError === 'quota'
      ? t('editor.autosave.quotaError')
      : saveError === 'unavailable'
        ? t('editor.autosave.unavailableError')
        : null

  const handleDownload = async () => {
    if (isExporting) return
    setError(null)

    if (!content.trim()) {
      setError(t('editor.errors.emptyExport'))
      return
    }

    setIsExporting(true)
    try {
      try {
        const { generateTextPDF } = await import('../utils/textPdfGenerator')
        await generateTextPDF(content, documentName)
      } catch (textError) {
        // Keep exporting even if the vector pipeline is unavailable (for
        // example an old browser without WASM). The screenshot path is the
        // last-resort fallback; the text path is the default.
        console.error('Text PDF export failed; falling back to image PDF:', textError)
        const { generatePDF } = await import('../utils/pdfGenerator')
        await generatePDF(content, documentName)
      }
      trackStatEvent('pdf_export')
    } catch (err) {
      console.error('PDF generation failed:', err)
      setError(t('editor.errors.exportFailed'))
    } finally {
      setIsExporting(false)
    }
  }

  const readFile = (file: File) => {
    if (!isMarkdownFile(file)) {
      setError(t('editor.errors.invalidFileType'))
      return
    }

    const reader = new FileReader()
    reader.onload = (e) => {
      const text = String(e.target?.result ?? '')
      const fileName = file.name.replace(/\.[^/.]+$/, '') || t('documents.untitled')
      addDocument({ title: fileName, content: text })
      setError(null)
    }
    reader.onerror = () => setError(t('editor.errors.readFileFailed'))
    reader.readAsText(file)
  }

  return (
    <header className="shanye-header">
      <div className="shanye-top">
        <Link className="shanye-brand" dir="ltr" to="/about" aria-label={t('brand.link')} title={t('brand.link')}>
          <MountainMark />
          <span>Markdown <i>to</i> PDF</span>
        </Link>
        <div className="shanye-tabs editor-view-bar editor-scroll-x">{views}</div>
        <div className="shanye-actions">
          <span
            className="shanye-save"
            aria-live="polite"
            title={saveErrorText ?? t('editor.autosave.tooltip')}
          >
            {saveStatus === 'saving' ? (
              <><Loader2 size={13} className="animate-spin" />{t('editor.autosave.saving')}</>
            ) : saveStatus === 'error' ? (
              <><AlertCircle size={13} />{t('editor.autosave.failed')}</>
            ) : (
              <><Check size={13} />{savedAt
                ? t('editor.autosave.savedAt', { time: formatClockTime(savedAt) })
                : t('editor.autosave.saved')}</>
            )}
          </span>
          <button
            type="button"
            id="sidebar-toggle"
            onClick={onOpenSidebar}
            aria-label={t('documents.localDocuments')}
            aria-controls="documents-sidebar"
            aria-expanded={sidebarOpen}
            title={t('documents.localDocuments')}
          >
            <BookOpen size={18} />
            <span>{t('documents.localDocuments')}</span>
          </button>
          <div className="shanye-more" ref={moreRef}>
            <button
              type="button"
              onClick={() => setMoreOpen(!moreOpen)}
              aria-expanded={moreOpen}
              aria-label={`${t('editor.upload')} / ${t('editor.watermark')} / ${t('common.language')}`}
            >
              <MoreHorizontal size={20} />
              {watermarkEnabled && <span className="shanye-dot" />}
            </button>
            {moreOpen && (
              <div className="shanye-popover">
                <button
                  type="button"
                  title={t('editor.uploadFileTitle')}
                  onClick={() => {
                    setMoreOpen(false)
                    fileInputRef.current?.click()
                  }}
                >
                  <Upload size={16} />{t('editor.upload')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false)
                    setShowWatermarkModal(true)
                  }}
                  title={t('watermark.settings')}
                >
                  <Stamp size={16} />{t('editor.watermark')}
                  {watermarkEnabled && <Check size={14} />}
                </button>
                {!isLoggedIn && (
                  <Link to="/login"><LogIn size={16} />{t('auth.login')}</Link>
                )}
                <LanguageSwitcher />
              </div>
            )}
          </div>
          <button
            type="button"
            data-testid="share-open"
            className="shanye-share"
            aria-label={t('share.action')}
            title={t('share.title')}
            aria-haspopup="dialog"
            onClick={() => setShareId(useEditorStore.getState().activeDocumentId)}
          >
            <Share2 size={17} />
            <span>{t('share.action')}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="shanye-download"
            disabled={isExporting}
            title={isExporting ? t('editor.exporting') : t('editor.downloadPdf')}
            aria-label={isExporting ? t('editor.exporting') : t('editor.downloadPdf')}
          >
            {isExporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            <span>{isExporting ? t('editor.exporting') : t('editor.downloadPdf')}</span>
          </button>
        </div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {saveStatus === 'error' && saveErrorText && (
        <p className="text-sm text-red-600" role="alert">
          {saveErrorText}
        </p>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        className="hidden"
        aria-label={t('editor.uploadAria')}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) readFile(file)
          e.target.value = ''
        }}
      />
      {shareId && <ShareDialog documentId={shareId} onClose={() => setShareId(null)} />}
      {showWatermarkModal && (
        <WatermarkSettingsModal onClose={() => setShowWatermarkModal(false)} />
      )}
    </header>
  )
}

export default EditorHeader
