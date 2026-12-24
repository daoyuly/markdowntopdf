import InfoPageLayout from '../components/InfoPageLayout'

const PRIVACY_SECTIONS = [
  'browserData',
  'account',
  'statistics',
  'thirdParty',
  'use',
  'sharing',
  'retention',
  'rights',
  'updates',
  'contact',
] as const

const PrivacyPage = () => <InfoPageLayout page="privacy" sections={PRIVACY_SECTIONS} />

export default PrivacyPage
