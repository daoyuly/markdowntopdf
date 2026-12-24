import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Network, PenLine, Presentation } from 'lucide-react'
import { useEditorStore } from '../stores/editorStore'
import { extractSlides } from '../utils/slidesExtraction'

const views = [
  ['editor.editor', PenLine],
  ['mindmap.title', Network],
  ['slides.title', Presentation],
  ['editor.preview', BookOpen],
] as const

export default function NoteExample({ startWithMap = false }: { startWithMap?: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [view, setView] = useState<number>(startWithMap ? 1 : 0)
  const [page, setPage] = useState(0)
  const title = t('brand.question')
  const paths = [
    [t('brand.hill'), t('brand.steps')],
    [t('brand.river'), t('brand.flat')],
  ]
  const content = ['# ' + title, ...paths.map(([name, fact]) => '## ' + name + '\n- ' + fact)].join('\n\n')
  const slides = extractSlides(content).slides
  const current = slides[page]
  const openExample = () => {
    useEditorStore.getState().addDocument({ title, content })
    navigate('/')
  }

  return (
    <div className="note-example">
      <div role="group" aria-label={t('brand.views')} className="note-views">
        {views.map(([key, Icon], index) => (
          <button key={key} type="button" aria-pressed={view === index} onClick={() => setView(index)}>
            <Icon size={16} aria-hidden />{t(key)}
          </button>
        ))}
      </div>
      <div className="note-body" aria-live="polite">
        {view === 0 && <pre dir="auto">{content}</pre>}
        {view === 1 && (
          <div className="note-map">
            <strong>{title}</strong>
            <ul>
              {paths.map(([name, fact]) => (
                <li key={name}><b>{name}</b><span>{fact}</span></li>
              ))}
            </ul>
          </div>
        )}
        {view === 2 && (
          <div className="note-slide">
            <strong>{current.title}</strong>
            <span>{current.content.split('\n').slice(1).join(' ').replace(/^- /, '')}</span>
            <div dir="ltr">
              <button type="button" aria-label={t('slides.previous')} disabled={!page} onClick={() => setPage(page - 1)}>
                <ChevronLeft size={18} />
              </button>
              {page + 1} / {slides.length}
              <button type="button" aria-label={t('slides.next')} disabled={page === slides.length - 1} onClick={() => setPage(page + 1)}>
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        )}
        {view === 3 && (
          <div className="note-read">
            <strong>{title}</strong>
            {paths.map(([name, fact]) => (
              <div key={name}><b>{name}</b><ul><li>{fact}</li></ul></div>
            ))}
          </div>
        )}
      </div>
      <div className="note-bottom">
        <span dir="ltr">.md</span>
        <button type="button" onClick={openExample}>{t('brand.tryExample')} <ArrowRight size={16} aria-hidden /></button>
      </div>
    </div>
  )
}
