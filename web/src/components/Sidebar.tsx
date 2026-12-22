import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, ExternalLink, FilePlus2, FileText, Loader2, LogIn, LogOut, Trash2 } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { useEditorStore } from '../stores/editorStore'
import { getLanguageInfo } from '../i18n/config'
import { formatDocumentTime, type LocalDocument } from '../utils/localDocuments'
import { buildDocumentsExport } from '../utils/exportDocuments'
import { trackStatEvent } from '../services/analytics'
import { buildDeepSeekUrl, DEEPSEEK_CHAT_URL, DEEPSEEK_MAX_URL_LENGTH, resolveDeepSeekText } from '../utils/deepseekLink'
import { getActiveEditorSelection } from '../utils/editorSelection'
import logo from '../assets/logo.webp'

interface SidebarProps {
  onLoginClick: () => void
}

const Sidebar = ({ onLoginClick }: SidebarProps) => {
  const { t, i18n } = useTranslation()
  const locale = getLanguageInfo(i18n.resolvedLanguage ?? i18n.language).locale
  const { isLoggedIn, user, logout } = useAuthStore()
  const documents = useEditorStore((state) => state.documents)
  const activeDocumentId = useEditorStore((state) => state.activeDocumentId)
  const content = useEditorStore((state) => state.content)
  const addDocument = useEditorStore((state) => state.addDocument)
  const selectDocument = useEditorStore((state) => state.selectDocument)
  const deleteDocument = useEditorStore((state) => state.deleteDocument)
  const [deepseekNotice, setDeepseekNotice] = useState<string | null>(null)
  const [manualCopyText, setManualCopyText] = useState<string | null>(null)
  const [exportingAll, setExportingAll] = useState(false)
  const [exportNotice, setExportNotice] = useState<{ text: string; error: boolean } | null>(null)
  const noticeTimerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    },
    []
  )

  const showDeepseekNotice = (message: string) => {
    setDeepseekNotice(message)
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setDeepseekNotice(null), 9000)
  }

  const openDeepSeekTab = (url: string): boolean => {
    const opened = window.open(url, '_blank')
    if (opened) {
      opened.opener = null
      return true
    }
    showDeepseekNotice(t('deepseek.blocked'))
    return false
  }

  const handleDeepSeekLink = async () => {
    const text = resolveDeepSeekText(getActiveEditorSelection(), content)
    if (!text.trim()) {
      showDeepseekNotice(t('deepseek.empty'))
      return
    }

    const url = buildDeepSeekUrl(text)
    if (url.length <= DEEPSEEK_MAX_URL_LENGTH) {
      openDeepSeekTab(url)
      return
    }

    // Too long for a URL: copy the text and open a blank new chat instead.
    if (!openDeepSeekTab(DEEPSEEK_CHAT_URL)) return
    try {
      await navigator.clipboard.writeText(text)
      showDeepseekNotice(t('deepseek.copied'))
    } catch {
      setManualCopyText(text)
    }
  }

  const sortedDocuments = useMemo(
    () => [...documents].sort((a, b) => b.updatedAt - a.updatedAt),
    [documents]
  )

  const getTitle = (document: LocalDocument) =>
    document.title.trim() || t('documents.untitled')

  const handleDelete = (document: LocalDocument) => {
    const title = getTitle(document)
    if (window.confirm(t('documents.deleteConfirm', { title }))) {
      deleteDocument(document.id, t('documents.untitled'))
    }
  }

  const handleExportAll = async () => {
    if (exportingAll) return
    setExportingAll(true)
    setExportNotice(null)
    try {
      const archive = await buildDocumentsExport(sortedDocuments, {
        untitledLabel: t('documents.untitled'),
      })
      const url = URL.createObjectURL(new Blob([archive.bytes], { type: 'application/zip' }))
      const link = document.createElement('a')
      link.href = url
      link.download = archive.fileName
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExportNotice({
        text: t('documents.exportDone', { count: archive.manifest.documents.length }),
        error: false,
      })
    } catch (exportError) {
      console.error('Failed to export documents:', exportError)
      setExportNotice({ text: t('documents.exportFailed'), error: true })
    } finally {
      setExportingAll(false)
    }
  }

  return (
    <aside className="w-64 bg-gray-800 text-white flex flex-col flex-shrink-0">
      <div className="p-4 flex items-center gap-2 border-b border-gray-700">
        <div className="w-8 h-8 rounded flex items-center justify-center bg-white flex-shrink-0">
          <img src={logo} alt="logo" className="w-8 h-8" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">Markdown to PDF</p>
          <p className="text-xs text-gray-400">{t('documents.subtitle')}</p>
        </div>
      </div>

      <div className="p-3">
        <button
          type="button"
          onClick={() => {
            addDocument({ untitledLabel: t('documents.untitled') })
            trackStatEvent('new_document')
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-sm font-medium transition-colors"
          title={t('documents.newDocument')}
        >
          <FilePlus2 size={16} />
          {t('documents.newDocument')}
        </button>
        <button
          type="button"
          onClick={() => void handleExportAll()}
          disabled={exportingAll || documents.length === 0}
          title={t('documents.exportAllTitle')}
          className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-gray-600 text-sm text-gray-200 hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {exportingAll ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
          {exportingAll ? t('documents.exportingAll') : t('documents.exportAll')}
        </button>
        {exportNotice && (
          <p
            role={exportNotice.error ? 'alert' : 'status'}
            className={`mt-2 text-[11px] leading-snug ${exportNotice.error ? 'text-red-300' : 'text-gray-300'}`}
          >
            {exportNotice.text}
          </p>
        )}
      </div>

      <div className="px-4 pb-1 flex items-center justify-between text-xs text-gray-400">
        <span>{t('documents.localDocuments')}</span>
        <span>{documents.length}</span>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
        {sortedDocuments.map((document) => {
          const title = getTitle(document)
          const isActive = document.id === activeDocumentId
          return (
            <div
              key={document.id}
              className={`group flex items-start gap-1 rounded-md px-2 py-1.5 transition-colors ${
                isActive ? 'bg-gray-700' : 'hover:bg-gray-700/60'
              }`}
            >
              <button
                type="button"
                onClick={() => selectDocument(document.id)}
                aria-current={isActive ? 'true' : undefined}
                className="flex-1 min-w-0 text-left"
                title={title}
              >
                <span className="flex items-center gap-2">
                  <FileText
                    size={14}
                    className={isActive ? 'text-blue-300 flex-shrink-0' : 'text-gray-400 flex-shrink-0'}
                  />
                  <span className="truncate text-sm">{title}</span>
                </span>
                <span className="mt-0.5 block pl-5 text-[11px] text-gray-400">
                  {formatDocumentTime(document.updatedAt, Date.now(), locale)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleDelete(document)}
                aria-label={t('documents.deleteAria', { title })}
                title={t('documents.deleteTitle')}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-gray-400 hover:text-red-300 hover:bg-gray-600 transition-opacity"
              >
                <Trash2 size={14} />
              </button>
            </div>
          )
        })}
      </div>

      <div className="border-t border-gray-700 p-3">
        <button
          type="button"
          onClick={() => void handleDeepSeekLink()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 mb-2 rounded-md border border-gray-600 text-sm text-gray-200 hover:bg-gray-600 transition-colors"
          title={t('deepseek.linkTitle')}
        >
          <ExternalLink size={14} aria-hidden="true" />
          {t('deepseek.link')}
        </button>
        {deepseekNotice && (
          <p role="status" className="mb-2 text-[11px] leading-snug text-gray-300">
            {deepseekNotice}
          </p>
        )}
        <p className="text-[11px] text-gray-500 pb-2">{t('documents.savedNote')}</p>
        {!isLoggedIn ? (
          <button
            type="button"
            onClick={onLoginClick}
            className="w-full flex items-center justify-center gap-2 bg-gray-700 text-white px-4 py-2 rounded-md hover:bg-gray-600 transition-colors duration-200 text-sm"
          >
            <LogIn size={14} />
            {t('documents.loginRegister')}
          </button>
        ) : (
          <div className="space-y-2">
            <div className="text-sm text-gray-300 truncate">
              {t('documents.welcome', { name: user?.name ?? '' })}
            </div>
            <button
              type="button"
              onClick={logout}
              className="w-full flex items-center justify-center gap-2 bg-gray-700 text-white px-4 py-2 rounded-md hover:bg-gray-600 transition-colors duration-200 text-sm"
            >
              <LogOut size={14} />
              {t('auth.logout')}
            </button>
          </div>
        )}
      </div>

      {manualCopyText !== null && (
        <div
          className="modal-overlay"
          role="presentation"
          onClick={() => setManualCopyText(null)}
        >
          <div
            className="modal-content max-w-lg w-full p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="deepseek-manual-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="deepseek-manual-title" className="text-lg font-semibold text-gray-900">
              {t('deepseek.manualTitle')}
            </h2>
            <p className="mt-2 text-sm text-gray-600">{t('deepseek.manualHint')}</p>
            <textarea
              readOnly
              value={manualCopyText}
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              className="input-field mt-4 h-48 w-full resize-none font-mono text-xs"
              aria-label={t('deepseek.manualTitle')}
            />
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setManualCopyText(null)}
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}

export default Sidebar
