import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { FilePlus2, FileText, LogIn, LogOut, Trash2 } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { useEditorStore } from '../stores/editorStore'
import { getLanguageInfo } from '../i18n/config'
import { formatDocumentTime, type LocalDocument } from '../utils/localDocuments'
import { trackStatEvent } from '../services/analytics'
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
  const addDocument = useEditorStore((state) => state.addDocument)
  const selectDocument = useEditorStore((state) => state.selectDocument)
  const deleteDocument = useEditorStore((state) => state.deleteDocument)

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
                <span className="mt-0.5 block pl-5 text-[0.6875rem] text-gray-400">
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
        <p className="text-[0.6875rem] text-gray-500 pb-2">{t('documents.savedNote')}</p>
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
    </aside>
  )
}

export default Sidebar
