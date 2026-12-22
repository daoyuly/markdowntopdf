import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Check, Download, LogIn, Upload, Loader2, Stamp } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { useEditorStore } from '../stores/editorStore'
import { useWatermarkStore } from '../stores/watermarkStore'
import { withNeutralFontScale } from '../stores/fontScaleStore'
import { formatClockTime } from '../utils/localDocuments'
import { trackStatEvent } from '../services/analytics'
import { Link } from 'react-router-dom'
import LanguageSwitcher from './LanguageSwitcher'
import WatermarkSettingsModal from './WatermarkSettingsModal'

const isMarkdownFile = (file: File) =>
  file.type === 'text/markdown' ||
  file.type === 'text/plain' ||
  /\.(md|markdown|txt)$/i.test(file.name)

const EditorHeader = () => {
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
      // The PDF has its own fixed typography; do not let the reading font
      // scale change page breaks or heading sizes while exporting.
      await withNeutralFontScale(async () => {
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
      })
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
    <div className="bg-white border-b border-gray-200 p-4 flex flex-col gap-2">
      <div className="flex justify-between items-center gap-4">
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
            <span>Markdown to PDF</span>
            <span
              aria-live="polite"
              title={saveErrorText ?? t('editor.autosave.tooltip')}
              className={`inline-flex items-center gap-1 text-xs ${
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
        <div className="flex gap-2 flex-shrink-0 items-center">
          <LanguageSwitcher />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-secondary"
            title={t('editor.uploadFileTitle')}
          >
            <Upload size={16} />
            {t('editor.upload')}
          </button>
          <button
            type="button"
            onClick={() => setShowWatermarkModal(true)}
            className={`btn-secondary relative ${
              watermarkEnabled ? 'ring-1 ring-blue-400 text-blue-700' : ''
            }`}
            title={t('watermark.settings')}
          >
            <Stamp size={16} />
            {t('editor.watermark')}
            {watermarkEnabled && (
              <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-blue-500" />
            )}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="btn-primary disabled:opacity-60 disabled:cursor-not-allowed"
            disabled={isExporting}
          >
            {isExporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            {isExporting ? t('editor.exporting') : t('editor.downloadPdf')}
          </button>
          {!isLoggedIn && (
            <Link to="/login" className="btn-secondary">
              <LogIn size={16} />
              {t('auth.login')}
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
