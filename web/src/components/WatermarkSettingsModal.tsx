import { useTranslation } from 'react-i18next'
import { useWatermarkStore } from '../stores/watermarkStore'
import { useAuthStore } from '../stores/authStore'

interface WatermarkSettingsModalProps {
  onClose: () => void
}

const WatermarkSettingsModal = ({ onClose }: WatermarkSettingsModalProps) => {
  const { t } = useTranslation()
  const userName = useAuthStore((state) => state.user?.name ?? null)
  const {
    enabled,
    previewVisible,
    text,
    opacity,
    fontSize,
    rotate,
    gapX,
    gapY,
    color,
    bold,
    setEnabled,
    setPreviewVisible,
    setText,
    setOpacity,
    setFontSize,
    setRotate,
    setGapX,
    setGapY,
    setColor,
    setBold,
    resetToDefaults,
  } = useWatermarkStore()

  const showEmptyHint = enabled && !text.trim()

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content max-w-lg w-full max-h-[90vh] overflow-y-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-gray-900">{t('watermark.settings')}</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-500 hover:text-gray-800 text-sm"
          >
            {t('common.close')}
          </button>
        </div>

        <div className="space-y-4 text-sm">
          <label className="flex items-center justify-between gap-4">
            <span className="text-gray-800">{t('watermark.enable')}</span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
          </label>

          <label
            className={`flex items-center justify-between gap-4 ${
              enabled ? '' : 'opacity-50'
            }`}
          >
            <span className="text-gray-800">{t('watermark.showInPreview')}</span>
            <input
              type="checkbox"
              checked={previewVisible}
              disabled={!enabled}
              onChange={(e) => setPreviewVisible(e.target.checked)}
            />
          </label>

          <div>
            <label className="block text-gray-800 mb-1" htmlFor="wm-text">
              {t('watermark.text')}
            </label>
            <input
              id="wm-text"
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="input-field w-full"
              placeholder={t('watermark.textPlaceholder')}
            />
            {showEmptyHint && (
              <p className="mt-1 text-amber-600 text-xs">{t('watermark.textRequired')}</p>
            )}
          </div>

          <label className="block">
            <span className="text-gray-800">
              {t('watermark.opacity', { value: opacity.toFixed(2) })}
            </span>
            <input
              type="range"
              min={0.05}
              max={0.4}
              step={0.01}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              className="w-full mt-1"
            />
          </label>

          <label className="block">
            <span className="text-gray-800">{t('watermark.fontSize', { value: fontSize })}</span>
            <input
              type="range"
              min={14}
              max={64}
              step={1}
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="w-full mt-1"
            />
          </label>

          <label className="block">
            <span className="text-gray-800">{t('watermark.rotation', { value: rotate })}</span>
            <input
              type="range"
              min={-60}
              max={60}
              step={1}
              value={rotate}
              onChange={(e) => setRotate(Number(e.target.value))}
              className="w-full mt-1"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-gray-800">{t('watermark.gapX')}</span>
              <input
                type="number"
                min={60}
                max={400}
                value={gapX}
                onChange={(e) => setGapX(Number(e.target.value) || 60)}
                className="input-field w-full mt-1"
              />
            </label>
            <label className="block">
              <span className="text-gray-800">{t('watermark.gapY')}</span>
              <input
                type="number"
                min={60}
                max={400}
                value={gapY}
                onChange={(e) => setGapY(Number(e.target.value) || 60)}
                className="input-field w-full mt-1"
              />
            </label>
          </div>

          <div className="flex items-center gap-3">
            <label className="text-gray-800" htmlFor="wm-color">
              {t('watermark.color')}
            </label>
            <input
              id="wm-color"
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-8 w-12 cursor-pointer"
            />
            <input
              type="text"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="input-field flex-1 font-mono text-xs"
            />
          </div>

          <label className="flex items-center justify-between gap-4">
            <span className="text-gray-800">{t('watermark.bold')}</span>
            <input
              type="checkbox"
              checked={bold}
              onChange={(e) => setBold(e.target.checked)}
            />
          </label>
        </div>

        <div className="mt-6 flex justify-between gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => resetToDefaults(userName)}
          >
            {t('watermark.reset')}
          </button>
          <button type="button" className="btn-primary" onClick={onClose}>
            {t('watermark.done')}
          </button>
        </div>

        <p className="mt-3 text-xs text-gray-500">
          {t('watermark.storageNote')}
        </p>
      </div>
    </div>
  )
}

export default WatermarkSettingsModal
