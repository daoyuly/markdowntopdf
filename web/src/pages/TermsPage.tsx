import InfoPageLayout from '../components/InfoPageLayout'

const TERMS_SECTIONS = [
  'service',
  'account',
  'use',
  'content',
  'localData',
  'privacy',
  'disclaimer',
  'changes',
  'law',
  'contact',
] as const

const TermsPage = () => <InfoPageLayout page="terms" sections={TERMS_SECTIONS} />

export default TermsPage
