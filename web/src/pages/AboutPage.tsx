import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, PenLine, Play } from 'lucide-react'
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
        <div className="about-actions">
          <Link to="/" className="guide-action"><PenLine size={18} aria-hidden />{t('brand.start')}</Link>
          <a className="about-watch" href="#video" dir="ltr" lang="en" aria-label="A Weekend in Kyoto (0:30)">
            <Play size={17} aria-hidden fill="currentColor" /> 0:30
          </a>
        </div>
      </section>
      <figure className="about-film" id="video" dir="ltr" lang="en">
        <video
          aria-labelledby="film-title"
          controls
          playsInline
          preload="none"
          poster="/promo/kyoto.webp"
          src="https://daoyu-blog-oss.oss-cn-beijing.aliyuncs.com/Weekend-in-Kyoto-EN.mp4"
        >
          <track kind="captions" src="/promo/kyoto.vtt" srcLang="en" label="English" default />
        </video>
        <figcaption id="film-title">A Weekend in Kyoto · English · 0:30</figcaption>
      </figure>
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
