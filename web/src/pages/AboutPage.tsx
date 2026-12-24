import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, PenLine } from 'lucide-react'
import GuideLayout from '../components/GuideLayout'
import NoteExample from '../components/NoteExample'
import { MountainMark } from '../components/EditorLayout'

export default function AboutPage() {
  const { t } = useTranslation()
  return (
    <GuideLayout>
      <section className="about-hero">
        <h1>{t('footer.slogan')}</h1>
        <p>{t('brand.principle')}</p>
        <Link to="/" className="guide-action"><PenLine size={18} aria-hidden />{t('brand.start')}</Link>
      </section>
      <section className="about-story">
        <div>
          <span className="guide-kicker" dir="ltr">Markdown to PDF</span>
          <h2>{t('brand.views')}</h2>
          <p>{t('brand.story')}</p>
          <p>{t('brand.explain')}</p>
          <Link to="/help" className="guide-text-link">{t('help.title')} <ArrowRight size={16} aria-hidden /></Link>
        </div>
        <NoteExample startWithMap />
      </section>
      <section className="about-statement">
        <MountainMark />
        <p>{t('brand.statement')}</p>
        <Link to="/" className="guide-text-link">{t('brand.start')} <ArrowRight size={16} aria-hidden /></Link>
      </section>
    </GuideLayout>
  )
}
