import MarkdownDocument from './MarkdownDocument'

interface MarkdownPreviewProps {
  content: string
}

const MarkdownPreview = ({ content }: MarkdownPreviewProps) => {
  return (
    <div className="h-full overflow-auto p-6">
      <div className="max-w-4xl mx-auto">
        <MarkdownDocument content={content} mode="preview" />
      </div>
    </div>
  )
}

export default MarkdownPreview
