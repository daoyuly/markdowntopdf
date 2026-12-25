import { useTranslation } from 'react-i18next'
import type en from './locales/en.json'

export const useShareText = () => {
  const { t } = useTranslation()
  return {
    ...(t('share', { returnObjects: true }) as typeof en.share),
    home: t('stats.backHome'),
    retry: t('stats.retry'),
    close: t('common.close'),
  }
}
