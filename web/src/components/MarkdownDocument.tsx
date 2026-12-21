import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Components } from 'react-markdown'
import { useTranslation } from 'react-i18next'

export type MarkdownDocumentMode = 'preview' | 'pdf'

interface MarkdownDocumentProps {
  content: string
  mode?: MarkdownDocumentMode
}

const createComponents = (mode: MarkdownDocumentMode): Components => {
  const isPdf = mode === 'pdf'

  return {
    h1: ({ children }) => (
      <h1
        className={
          isPdf
            ? 'text-2xl font-bold text-gray-900 mb-4 mt-6 first:mt-0 break-words'
            : 'text-3xl font-bold text-gray-900 mb-4 mt-6 first:mt-0 break-words'
        }
      >
        {children}
      </h1>
    ),
    h2: ({ children }) => (
      <h2 className="text-2xl font-bold text-gray-900 mb-3 mt-6 break-words">{children}</h2>
    ),
    h3: ({ children }) => (
      <h3 className="text-xl font-bold text-gray-900 mb-2 mt-4 break-words">{children}</h3>
    ),
    h4: ({ children }) => (
      <h4 className="text-lg font-semibold text-gray-900 mb-2 mt-4 break-words">{children}</h4>
    ),
    p: ({ children }) => (
      <p className="text-gray-700 mb-4 leading-relaxed break-words">{children}</p>
    ),
    ul: ({ children }) => (
      <ul className="list-disc pl-6 mb-4 space-y-1">{children}</ul>
    ),
    ol: ({ children }) => (
      <ol className="list-decimal pl-6 mb-4 space-y-1">{children}</ol>
    ),
    li: ({ children, className }) => (
      <li className={`text-gray-700 break-words ${className ?? ''}`}>{children}</li>
    ),
    code: ({ children, className }) => {
      const isInline = !className
      if (isInline) {
        return (
          <code className="bg-gray-100 text-gray-800 px-1.5 py-0.5 rounded text-[0.9em] font-mono break-words">
            {children}
          </code>
        )
      }
      return (
        <code className="block text-sm text-gray-800 font-mono whitespace-pre-wrap break-words">
          {children}
        </code>
      )
    },
    pre: ({ children }) => (
      <pre className="bg-gray-100 p-4 rounded-lg overflow-x-auto mb-4 text-sm leading-relaxed">
        {children}
      </pre>
    ),
    blockquote: ({ children }) => (
      <blockquote className="border-l-4 border-gray-300 pl-4 italic text-gray-600 mb-4">
        {children}
      </blockquote>
    ),
    a: ({ children, href }) => (
      <a
        href={href}
        className="text-blue-600 underline break-all"
        target="_blank"
        rel="noopener noreferrer"
      >
        {children}
      </a>
    ),
    strong: ({ children }) => (
      <strong className="font-bold text-gray-900">{children}</strong>
    ),
    em: ({ children }) => <em className="italic text-gray-700">{children}</em>,
    del: ({ children }) => <del className="text-gray-500">{children}</del>,
    hr: () => <hr className="my-6 border-t border-gray-300" />,
    img: ({ src, alt }) => (
      <img
        src={src}
        alt={alt ?? ''}
        className="max-w-full h-auto rounded my-4"
        loading={isPdf ? 'eager' : 'lazy'}
        crossOrigin="anonymous"
      />
    ),
    table: ({ children }) => (
      <div className="overflow-x-auto mb-4">
        <table className="w-full border-collapse text-sm">{children}</table>
      </div>
    ),
    thead: ({ children }) => <thead className="bg-gray-50">{children}</thead>,
    tbody: ({ children }) => <tbody>{children}</tbody>,
    tr: ({ children }) => <tr className="border-b border-gray-200">{children}</tr>,
    th: ({ children }) => (
      <th className="border border-gray-300 px-3 py-2 text-left font-semibold text-gray-900 break-words">
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className="border border-gray-300 px-3 py-2 text-gray-700 align-top break-words">
        {children}
      </td>
    ),
  }
}

const MarkdownDocument = ({ content, mode = 'preview' }: MarkdownDocumentProps) => {
  const { t } = useTranslation()
  const empty = !content.trim()

  return (
    <div
      className={
        mode === 'pdf'
          ? 'markdown-document markdown-document--pdf'
          : 'markdown-document markdown-document--preview'
      }
    >
      {empty ? (
        <p className="text-gray-400 italic">{t('markdown.empty')}</p>
      ) : (
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={createComponents(mode)}>
          {content}
        </ReactMarkdown>
      )}
    </div>
  )
}

export default MarkdownDocument
