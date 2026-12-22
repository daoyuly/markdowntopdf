import MarkdownDocument from './MarkdownDocument'
import WatermarkOverlay from './WatermarkOverlay'

interface MarkdownPreviewProps {
  content: string
  onEditDrawing?: (label: string) => void
}

const MarkdownPreview = ({ content, onEditDrawing }: MarkdownPreviewProps) => {
  return (
    <div className="h-full overflow-auto p-6">
      <div className="max-w-4xl mx-auto relative min-h-full">
        <MarkdownDocument content={content} mode="preview" onEditDrawing={onEditDrawing} />
        <WatermarkOverlay />
      </div>
    </div>
  )
}

export default MarkdownPreview
