import MarkdownDocument from './MarkdownDocument'
import WatermarkOverlay from './WatermarkOverlay'
import type { GfmTable } from '../utils/gfmTables'

interface MarkdownPreviewProps {
  content: string
  onEditDrawing?: (label: string) => void
  onEditTable?: (table: GfmTable) => void
  onOpenSheet?: (sheetId: string) => void
}

const MarkdownPreview = ({
  content,
  onEditDrawing,
  onEditTable,
  onOpenSheet,
}: MarkdownPreviewProps) => {
  return (
    <div className="h-full overflow-auto p-6">
      <div className="max-w-4xl mx-auto relative min-h-full">
        <MarkdownDocument
          content={content}
          mode="preview"
          onEditDrawing={onEditDrawing}
          onEditTable={onEditTable}
          onOpenSheet={onOpenSheet}
        />
        <WatermarkOverlay />
      </div>
    </div>
  )
}

export default MarkdownPreview
