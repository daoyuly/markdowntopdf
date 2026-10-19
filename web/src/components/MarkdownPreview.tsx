import MarkdownDocument from './MarkdownDocument'
import WatermarkOverlay from './WatermarkOverlay'

interface MarkdownPreviewProps {
  content: string
}

const MarkdownPreview = ({ content }: MarkdownPreviewProps) => {
  return (
    <div className="h-full overflow-auto p-6">
      <div className="max-w-4xl mx-auto relative min-h-full">
        <MarkdownDocument content={content} mode="preview" />
        <WatermarkOverlay />
      </div>
    </div>
  )
}

export default MarkdownPreview
