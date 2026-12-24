import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ChevronDown, ArrowRight, Network, Presentation, PencilRuler, Table2, Sparkles, Download } from 'lucide-react'
import GuideLayout from '../components/GuideLayout'
import NoteExample from '../components/NoteExample'
import { SHOW_SITE_STATS } from '../config/features'

const sections = [
  ['quick-start', 'help.quickStart.title'],
  ['views', 'brand.views'],
  ['tools', 'help.tools'],
  ['backup', 'help.localData.title'],
  ['security', 'help.security.title'],
  ['faq', 'help.faq.title'],
] as const

const HelpPage = () => {
  const { t, i18n } = useTranslation()
  const guidePath = i18n.language.startsWith('zh') ? '/guides/markdown-to-pdf/' : '/en/guides/markdown-to-pdf/'
  const heading = (index: number) => (
    <h2><span>0{index + 1}</span>{t(sections[index][1])}</h2>
  )
  return (
    <GuideLayout>
      <header className="help-title">
        <h1>{t('help.title')}</h1>
        <p>{t('help.intro')}</p>
      </header>
      <div className="help-grid">
        <nav aria-label={t('help.title')}>
          {sections.map(([id, key], index) => (
            <a key={id} href={'#' + id}><span>0{index + 1}</span>{t(key)}</a>
          ))}
        </nav>
        <article>
          <section id="quick-start">
            {heading(0)}
            <ol>
              {[1, 2, 3, 4].map(step => <li key={step}>{t('help.quickStart.step' + step)}</li>)}
            </ol>
            <Link to="/" className="guide-text-link">{t('brand.start')} <ArrowRight size={16} aria-hidden /></Link>
          </section>
          <section id="views">
            {heading(1)}
            <p>{t('help.viewTip')}</p>
            <NoteExample />
            <h3><Network size={18} />{t('mindmap.title')}</h3>
            <p>{t('help.mapGuide')}</p>
            <h3><Presentation size={18} />{t('slides.title')}</h3>
            <p>{t('help.slideGuide')}</p>
            <p className="help-keys">{t('slides.keyboardHint')}</p>
            <h3><Download size={18} />{t('editor.downloadPdf')}</h3>
            <p>{t('help.pdfGuide')}</p>
            <a href={guidePath} className="guide-text-link">{t('help.guideLink')} <ArrowRight size={16} aria-hidden /></a>
          </section>
          <section id="tools">
            {heading(2)}
            <h3><PencilRuler size={18} />{t('drawing.open')}</h3>
            <p>{t('help.drawGuide')}</p>
            <h3><Table2 size={18} />{t('sheets.gfmEditTitle')}</h3>
            <p>{t('help.tableGuide')}</p>
            <Link to="/sheets" className="guide-text-link">{t('sheets.manage')} <ArrowRight size={16} aria-hidden /></Link>
            <h3><Sparkles size={18} />{t('webLmStudio.link')}</h3>
            <p>{t('help.studioGuide')}</p>
            <h3>{t('deepseek.link')}</h3>
            <p>{t('deepseek.linkTitle')}</p>
            <Link to="/privacy#use" className="guide-text-link">{t('privacy.sections.use.title')} <ArrowRight size={16} aria-hidden /></Link>
            <h3>Markdown</h3>
            <p>{t('help.syntaxGuide')}</p>
            <pre className="help-syntax" dir="ltr">{['# ' + t('brand.question'), '## ' + t('brand.hill'), '- **' + t('brand.steps') + '**', '', '$a^2 + b^2 = c^2$', '', '```mermaid', 'flowchart LR', '  A[Markdown] --> B[PDF]', '```'].join('\n')}</pre>
          </section>
          <section id="backup">
            {heading(3)}
            {[1, 2, 3].map(n => <p key={n}>{t('help.localData.paragraph' + n)}</p>)}
          </section>
          <section id="security">
            {heading(4)}
            {['sanitize', 'privacy', 'account'].map(key => <p key={key}>{t('help.security.' + key)}</p>)}
            <Link to="/privacy" className="guide-text-link">{t('privacy.link')} <ArrowRight size={16} aria-hidden /></Link>
            {SHOW_SITE_STATS && <Link to="/stats" className="guide-text-link">{t('stats.link')}</Link>}
          </section>
          <section id="faq">
            {heading(5)}
            {[1, 2, 3, 4].map(id => (
              <details key={id}>
                <summary>{t('help.faq.q' + id)}<ChevronDown size={18} aria-hidden /></summary>
                <p>{t('help.faq.a' + id)}</p>
              </details>
            ))}
          </section>
        </article>
      </div>
    </GuideLayout>
  )
}

export default HelpPage
