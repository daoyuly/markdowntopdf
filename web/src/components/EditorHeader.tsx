import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Check, Download, LogIn, Menu, Upload, Loader2, Stamp } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { useEditorStore } from '../stores/editorStore'
import { useWatermarkStore } from '../stores/watermarkStore'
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
  sidebarOpen: boolean
  onOpenSidebar: () => void
}

const EditorHeader = ({ sidebarOpen, onOpenSidebar }: EditorHeaderProps) => {
  const { t } = useTranslation()
  const { isLoggedIn } = useAuthStore()
  const {
    content,
    documentName,
    saveStatus,
    savedAt,
    saveError,
    setDocumentName,
    addDocument,
  } = useEditorStore()
  const watermarkEnabled = useWatermarkStore((s) => s.enabled)
  const [isExporting, setIsExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showWatermarkModal, setShowWatermarkModal] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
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
    <div className="bg-white border-b border-gray-200 p-3 xl:p-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-[16rem] items-start gap-1">
          <button
            type="button"
            id="sidebar-toggle"
            onClick={onOpenSidebar}
            aria-label={t('documents.localDocuments')}
            aria-controls="documents-sidebar"
            aria-expanded={sidebarOpen}
            title={t('documents.localDocuments')}
            className="-ms-2 -mt-1 shrink-0 rounded-md p-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900 lg:hidden"
          >
            <Menu size={20} />
          </button>
          <div className="min-w-0 flex-1">
            <input
              type="text"
              value={documentName}
              onChange={(e) => setDocumentName(e.target.value)}
              className="text-lg font-semibold text-gray-800 bg-transparent border-b border-transparent focus:border-gray-300 focus:outline-none w-full max-w-md"
              aria-label={t('editor.documentName')}
              placeholder={t('documents.untitled')}
            />
            <div className="text-sm text-gray-600 flex items-center gap-2 flex-wrap">
              <span className="hidden xl:inline">Markdown to PDF</span>
              <span
                aria-live="polite"
                title={saveErrorText ?? t('editor.autosave.tooltip')}
                className={`inline-flex items-center gap-1 whitespace-nowrap text-xs ${
                  saveStatus === 'error'
                    ? 'text-red-600'
                    : saveStatus === 'saving'
                      ? 'text-gray-500'
                      : 'text-green-700'
                }`}
              >
                {saveStatus === 'saving' ? (
                  <>
                    <Loader2 size={12} className="animate-spin" />
                    {t('editor.autosave.saving')}
                  </>
                ) : saveStatus === 'error' ? (
                  <>
                    <AlertCircle size={12} />
                    {t('editor.autosave.failed')}
                  </>
                ) : (
                  <>
                    <Check size={12} />
                    {savedAt
                      ? t('editor.autosave.savedAt', { time: formatClockTime(savedAt) })
                      : t('editor.autosave.saved')}
                  </>
                )}
              </span>
            </div>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <LanguageSwitcher />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-secondary"
            title={t('editor.uploadFileTitle')}
            aria-label={t('editor.upload')}
          >
            <Upload size={16} />
            <span className="hidden xl:inline">{t('editor.upload')}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowWatermarkModal(true)}
            className={`btn-secondary relative ${
              watermarkEnabled ? 'ring-1 ring-blue-400 text-blue-700' : ''
            }`}
            title={t('watermark.settings')}
            aria-label={t('editor.watermark')}
          >
            <Stamp size={16} />
            <span className="hidden xl:inline">{t('editor.watermark')}</span>
            {watermarkEnabled && (
              <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-blue-500" />
            )}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="btn-primary disabled:opacity-60 disabled:cursor-not-allowed"
            disabled={isExporting}
            title={isExporting ? t('editor.exporting') : t('editor.downloadPdf')}
            aria-label={isExporting ? t('editor.exporting') : t('editor.downloadPdf')}
          >
            {isExporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            <span className="hidden xl:inline">
              {isExporting ? t('editor.exporting') : t('editor.downloadPdf')}
            </span>
          </button>
          {!isLoggedIn && (
            <Link to="/login" className="btn-secondary" aria-label={t('auth.login')} title={t('auth.login')}>
              <LogIn size={16} />
              <span className="hidden xl:inline">{t('auth.login')}</span>
            </Link>
          )}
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
      {showWatermarkModal && (
        <WatermarkSettingsModal onClose={() => setShowWatermarkModal(false)} />
      )}
    </div>
  )
}

export default EditorHeader
