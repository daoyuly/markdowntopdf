import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Download, ExternalLink, FilePlus2, FileSpreadsheet, FileText, Loader2, LogIn, LogOut, Share2, Trash2, X } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { useEditorStore } from '../stores/editorStore'
import { initializeSheetStore, useSheetStore } from '../stores/sheetStore'
import { getLanguageInfo } from '../i18n/config'
import { formatDocumentTime, type LocalDocument } from '../utils/localDocuments'
import { buildDocumentsExport } from '../utils/exportDocuments'
import { trackStatEvent } from '../services/analytics'
import { buildDeepSeekUrl, DEEPSEEK_CHAT_URL, DEEPSEEK_MAX_URL_LENGTH, resolveDeepSeekText } from '../utils/deepseekLink'
import { getActiveEditorSelection } from '../utils/editorSelection'
import { MountainMark } from './EditorLayout'
import ShareDialog from './ShareDialog'

interface SidebarProps {
  onLoginClick: () => void
  isOpen: boolean
  onClose: () => void
}

const Sidebar = ({ onLoginClick, isOpen, onClose }: SidebarProps) => {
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
  const [showShares, setShowShares] = useState(false)
  const [exportingAll, setExportingAll] = useState(false)
  const [exportNotice, setExportNotice] = useState<{ text: string; error: boolean } | null>(null)
  const noticeTimerRef = useRef<number | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const asideRef = useRef<HTMLElement>(null)
  const wasOpenRef = useRef(false)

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

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true
      closeButtonRef.current?.focus()
      return
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false
      document.getElementById('sidebar-toggle')?.focus()
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const aside = asideRef.current
    if (!aside) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const focusable = Array.from(
        aside.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0)
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen])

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
      await initializeSheetStore()
      const archive = await buildDocumentsExport(sortedDocuments, {
        untitledLabel: t('documents.untitled'),
        sheets: Object.values(useSheetStore.getState().docs),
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
    <>
    {isOpen && (
      <div
        className="fixed inset-0 z-[60] bg-black/50"
        aria-hidden="true"
        onClick={onClose}
      />
    )}
    <aside
      ref={asideRef}
      id="documents-sidebar"
      aria-label={t('documents.localDocuments')}
      role={isOpen ? 'dialog' : undefined}
      aria-modal={isOpen ? true : undefined}
      className={`fixed inset-y-0 start-0 z-[60] flex w-72 max-w-[85vw] flex-shrink-0 flex-col bg-[#faf9f4] text-[#233831] overflow-y-auto shadow-xl transition-transform duration-200 motion-reduce:transition-none ${
        isOpen ? 'visible translate-x-0' : 'invisible -translate-x-full rtl:translate-x-full'
      }`}
    >
      <div className="p-4 flex items-center gap-2 border-b border-[#dedfd5]">
        <div className="w-8 h-8 rounded flex items-center justify-center bg-white flex-shrink-0">
          <MountainMark />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">Markdown to PDF</p>
          <p className="text-xs text-[#616d65]">{t('documents.subtitle')}</p>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          title={t('common.close')}
          className="ml-auto flex-shrink-0 rounded-md p-2 text-[#46534c] hover:bg-[#e5ece3]"
        >
          <X size={18} />
        </button>
      </div>

      <div className="p-3">
        <button
          type="button"
          onClick={() => {
            addDocument({ untitledLabel: t('documents.untitled') })
            trackStatEvent('new_document')
            onClose()
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md bg-[#315749] text-white hover:bg-[#254637] text-sm font-medium transition-colors"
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
          className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#dedfd5] text-sm text-[#315749] hover:bg-[#e5ece3] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {exportingAll ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
          {exportingAll ? t('documents.exportingAll') : t('documents.exportAll')}
        </button>
        <Link
          to="/sheets"
          onClick={onClose}
          className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#dedfd5] text-sm text-[#315749] hover:bg-[#e5ece3] transition-colors"
          title={t('sheets.subtitle')}
        >
          <FileSpreadsheet size={16} />
          {t('sheets.title')}
        </Link>
        <button
          type="button"
          data-testid="share-manage"
          aria-haspopup="dialog"
          onClick={() => {
            onClose()
            setShowShares(true)
          }}
          className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#dedfd5] text-sm text-[#315749] hover:bg-[#e5ece3]"
        >
          <Share2 size={16} />
          {t('share.manage')}
        </button>
        {exportNotice && (
          <p
            role={exportNotice.error ? 'alert' : 'status'}
            className={`mt-2 text-[11px] leading-snug ${exportNotice.error ? 'text-red-700' : 'text-[#46534c]'}`}
          >
            {exportNotice.text}
          </p>
        )}
      </div>

      <div className="px-4 pb-1 flex items-center justify-between text-xs text-[#616d65]">
        <span>{t('documents.localDocuments')}</span>
        <span>{documents.length}</span>
      </div>

      <div className="flex-1 min-h-24 overflow-y-auto px-2 pb-2 space-y-1">
        {sortedDocuments.map((document) => {
          const title = getTitle(document)
          const isActive = document.id === activeDocumentId
          return (
            <div
              key={document.id}
              className={`group flex items-start gap-1 rounded-md px-2 py-1.5 transition-colors ${
                isActive ? 'bg-[#e5ece3]' : 'hover:bg-[#e5ece3]/60'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  selectDocument(document.id)
                  onClose()
                }}
                aria-current={isActive ? 'true' : undefined}
                className="flex-1 min-w-0 text-left"
                title={title}
              >
                <span className="flex items-center gap-2">
                  <FileText
                    size={14}
                    className={isActive ? 'text-[#315749] flex-shrink-0' : 'text-[#616d65] flex-shrink-0'}
                  />
                  <span className="truncate text-sm">{title}</span>
                </span>
                <span className="mt-0.5 block pl-5 text-[11px] text-[#616d65]">
                  {formatDocumentTime(document.updatedAt, Date.now(), locale)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleDelete(document)}
                aria-label={t('documents.deleteAria', { title })}
                title={t('documents.deleteTitle')}
                className="p-1.5 rounded text-[#616d65] hover:text-red-700 hover:bg-[#d9e4d8] hover:text-[#233831] transition-opacity focus:opacity-100 lg:p-1 lg:opacity-0 lg:group-hover:opacity-100"
              >
                <Trash2 size={14} />
              </button>
            </div>
          )
        })}
      </div>

      <div className="border-t border-[#dedfd5] p-3">
        <button
          type="button"
          onClick={() => void handleDeepSeekLink()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 mb-2 rounded-md border border-[#dedfd5] text-sm text-[#315749] hover:bg-[#d9e4d8] hover:text-[#233831] transition-colors"
          aria-describedby="deepseek-disclosure"
        >
          <ExternalLink size={14} aria-hidden="true" />
          {t('deepseek.link')}
        </button>
        <p id="deepseek-disclosure" className="mb-2 text-xs leading-5 text-[#46534c]">{t('deepseek.linkTitle')}</p>
        {deepseekNotice && (
          <p role="status" className="mb-2 text-[11px] leading-snug text-[#46534c]">
            {deepseekNotice}
          </p>
        )}
        <p className="text-[11px] text-gray-500 pb-2">{t('documents.savedNote')}</p>
        {!isLoggedIn ? (
          <button
            type="button"
            onClick={() => {
              onClose()
              onLoginClick()
            }}
            className="w-full flex items-center justify-center gap-2 bg-[#315749] text-white px-4 py-2 rounded-md hover:bg-[#d9e4d8] hover:text-[#233831] transition-colors duration-200 text-sm"
          >
            <LogIn size={14} />
            {t('documents.loginRegister')}
          </button>
        ) : (
          <div className="space-y-2">
            <div className="text-sm text-[#46534c] truncate">
              {t('documents.welcome', { name: user?.name ?? '' })}
            </div>
            <button
              type="button"
              onClick={logout}
              className="w-full flex items-center justify-center gap-2 bg-[#315749] text-white px-4 py-2 rounded-md hover:bg-[#d9e4d8] hover:text-[#233831] transition-colors duration-200 text-sm"
            >
              <LogOut size={14} />
              {t('auth.logout')}
            </button>
          </div>
        )}
      </div>

    </aside>
    {showShares && <ShareDialog onClose={() => setShowShares(false)} />}
    {manualCopyText !== null && (
      <div
        className="modal-overlay z-[70]"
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
    </>
  )
}

export default Sidebar
