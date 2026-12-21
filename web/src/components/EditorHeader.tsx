import { useRef, useState } from 'react'
import { AlertCircle, Check, Download, LogIn, Upload, Loader2, Stamp } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { useEditorStore } from '../stores/editorStore'
import { useWatermarkStore } from '../stores/watermarkStore'
import { generatePDF } from '../utils/pdfGenerator'
import { DEFAULT_DOCUMENT_TITLE, formatClockTime } from '../utils/localDocuments'
import { Link } from 'react-router-dom'
import LanguageSwitcher from './LanguageSwitcher'
import WatermarkSettingsModal from './WatermarkSettingsModal'

const isMarkdownFile = (file: File) =>
  file.type === 'text/markdown' ||
  file.type === 'text/plain' ||
  /\.(md|markdown|txt)$/i.test(file.name)

const EditorHeader = () => {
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

  const handleDownload = async () => {
    if (isExporting) return
    setError(null)

    if (!content.trim()) {
      setError('文档内容为空，无法导出')
      return
    }

    setIsExporting(true)
    try {
      await generatePDF(content, documentName)
    } catch (err) {
      console.error('PDF generation failed:', err)
      setError(err instanceof Error ? err.message : 'PDF 导出失败，请重试')
    } finally {
      setIsExporting(false)
    }
  }

  const readFile = (file: File) => {
    if (!isMarkdownFile(file)) {
      setError('请上传 .md / .markdown / .txt 文件')
      return
    }

    const reader = new FileReader()
    reader.onload = (e) => {
      const text = String(e.target?.result ?? '')
      const fileName = file.name.replace(/\.[^/.]+$/, '') || DEFAULT_DOCUMENT_TITLE
      addDocument({ title: fileName, content: text })
      setError(null)
    }
    reader.onerror = () => setError('读取文件失败')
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
            aria-label="文档名称"
            placeholder={DEFAULT_DOCUMENT_TITLE}
          />
          <div className="text-sm text-gray-600 flex items-center gap-2 flex-wrap">
            <span>Markdown to PDF</span>
            <span
              aria-live="polite"
              title={saveError ?? '文档自动保存在当前浏览器'}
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
                  正在保存…
                </>
              ) : saveStatus === 'error' ? (
                <>
                  <AlertCircle size={12} />
                  自动保存失败
                </>
              ) : (
                <>
                  <Check size={12} />
                  {savedAt ? `已保存到本地 ${formatClockTime(savedAt)}` : '自动保存到本地'}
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
            title="上传 Markdown 文件（作为新文档）"
          >
            <Upload size={16} />
            上传
          </button>
          <button
            type="button"
            onClick={() => setShowWatermarkModal(true)}
            className={`btn-secondary relative ${
              watermarkEnabled ? 'ring-1 ring-blue-400 text-blue-700' : ''
            }`}
            title="水印设置"
          >
            <Stamp size={16} />
            水印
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
            {isExporting ? '导出中…' : '下载 PDF'}
          </button>
          {!isLoggedIn && (
            <Link to="/login" className="btn-secondary">
              <LogIn size={16} />
              Login
            </Link>
          )}
        </div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {saveStatus === 'error' && saveError && (
        <p className="text-sm text-red-600" role="alert">
          {saveError}
        </p>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        className="hidden"
        aria-label="Upload markdown file"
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
