import { useMemo, type ReactNode } from 'react'
import 'katex/dist/katex.min.css'
import 'highlight.js/styles/github.css'
import ReactMarkdown, { uriTransformer } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeSlug from 'rehype-slug'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import type { Components } from 'react-markdown'
import type { PluggableList } from 'unified'
import { useTranslation } from 'react-i18next'
import MermaidDiagram from './MermaidDiagram'
import { remarkMermaid } from '../utils/remarkMermaid'
import SheetEmbed from './SheetEmbed'
import { isDrawingLabel } from '../utils/drawingReferences'
import {
  findGfmTables,
  normalizeGfmTableLeadIns,
  type GfmTable,
} from '../utils/gfmTables'
import { parseSheetBlockMeta } from '../utils/sheetBlocks'

export type MarkdownDocumentMode = 'preview' | 'pdf'

interface MarkdownDocumentProps {
  content: string
  mode?: MarkdownDocumentMode
  /** Called when a preview user clicks an inserted Excalidraw image. */
  onEditDrawing?: (label: string) => void
  /** Called when a preview user chooses to edit a GFM table with the sheet editor. */
  onEditTable?: (table: GfmTable) => void
  /** Called when a preview user opens an embedded standalone sheet. */
  onOpenSheet?: (sheetId: string) => void
  /** Slides also render off-screen for measurement/export; lazy images there
   * would never start loading because they are outside the viewport. */
  eagerImages?: boolean
}

type MarkdownAstNode = {
  type?: string
  lang?: string | null
  meta?: string | null
  value?: string
  identifier?: string
  label?: string
  data?: {
    hName?: string
    hProperties?: Record<string, unknown>
    hChildren?: Array<{ type: 'text'; value: string }>
  }
  children?: MarkdownAstNode[]
}

const MATH_FENCE_ALIASES = new Set(['math', 'latex', 'katex'])

/**
 * remark-math parses fenced ```math blocks. The reference site also accepts
 * ```latex and ```katex, so convert those code nodes to math nodes.
 */
const remarkMathFenceAliases = () => (tree: unknown) => {
  const visit = (node: MarkdownAstNode) => {
    if (
      node.type === 'code' &&
      node.lang &&
      MATH_FENCE_ALIASES.has(node.lang.toLowerCase())
    ) {
      const value = node.value ?? ''
      node.type = 'math'
      node.value = value
      node.data = {
        hName: 'div',
        hProperties: { className: ['math', 'math-display'] },
        hChildren: [{ type: 'text', value }],
      }
      node.lang = null
      node.meta = null
    }
    node.children?.forEach(visit)
  }
  visit(tree as MarkdownAstNode)
}

/** Preserve the reference label so preview images can open their drawing. */
const remarkDrawingReferenceLabels = () => (tree: unknown) => {
  const visit = (node: MarkdownAstNode) => {
    if (node.type === 'imageReference') {
      const label = node.identifier ?? node.label ?? ''
      if (isDrawingLabel(label)) {
        node.data = {
          ...node.data,
          hProperties: {
            ...(node.data?.hProperties ?? {}),
            'data-drawing-label': label,
          },
        }
      }
    }
    node.children?.forEach(visit)
  }
  visit(tree as MarkdownAstNode)
}

/** Mark `sheet` fences so the renderer can replace them with a sheet card. */
const remarkSheetBlocks = () => (tree: unknown) => {
  const visit = (node: MarkdownAstNode) => {
    if (node.type === 'code' && node.lang?.toLowerCase() === 'sheet') {
      const meta = parseSheetBlockMeta(node.meta ?? '')
      if (meta) {
        node.data = {
          ...node.data,
          hProperties: {
            ...(node.data?.hProperties ?? {}),
            'data-sheet-id': meta.id,
            ...(meta.range ? { 'data-sheet-range': meta.range } : {}),
          },
        }
      }
    }
    node.children?.forEach(visit)
  }
  visit(tree as MarkdownAstNode)
}

/**
 * GitHub-like HTML allowlist plus the class names our rendering plugins need.
 * Sanitising runs before KaTeX and highlight.js generate their own HTML.
 */
const markdownSanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'section', 'u'],
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'className'],
    img: [...(defaultSchema.attributes?.img ?? []), 'data-drawing-label', 'dataDrawingLabel'],
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      // rehype-raw normalises data-* properties to camelCase; keep the kebab
      // forms too because the sanitize order can change in the future.
      'data-sheet-id',
      'data-sheet-range',
      'dataSheetId',
      'dataSheetRange',
    ],
  },
  protocols: {
    ...defaultSchema.protocols,
    // Drawings inserted by the Excalidraw modal are self-contained PNG
    // data URLs; allow only that shape through the renderer below.
    src: [...(defaultSchema.protocols?.src ?? []), 'data'],
  },
}

// Pasted and drawn images are embedded as data URLs. Drawings are always
// PNG; pasted clipboard images may be JPEG, WebP, GIF, etc. Allow the common
// safe raster formats (SVG stays blocked) so those images render in preview.
const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|avif);base64,[A-Za-z0-9+/=]+$/i

const transformImageUri = (uri: string | null | undefined): string => {
  if (typeof uri === 'string' && SAFE_IMAGE_DATA_URL.test(uri)) return uri
  return uriTransformer(uri ?? '')
}

const remarkPlugins: PluggableList = [
  remarkGfm,
  remarkMath,
  remarkMermaid,
  remarkMathFenceAliases,
  remarkDrawingReferenceLabels,
  remarkSheetBlocks,
]
const rehypePlugins: PluggableList = [
  rehypeRaw,
  [rehypeSanitize, markdownSanitizeSchema],
  rehypeSlug,
  [rehypeKatex, { throwOnError: false }],
  [rehypeHighlight, { ignoreMissing: true, plainText: ['mermaid'] }],
]

const textFromChildren = (children: ReactNode): string => {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children)
  }
  if (Array.isArray(children)) {
    return children.map(textFromChildren).join('')
  }
  if (children && typeof children === 'object' && 'props' in children) {
    return textFromChildren(
      (children as { props?: { children?: ReactNode } }).props?.children
    )
  }
  return ''
}

const createComponents = (
  mode: MarkdownDocumentMode,
  options: {
    onEditDrawing?: (label: string) => void
    editDrawingLabel?: string
    onEditTable?: (table: GfmTable) => void
    editTableLabel?: string
    onOpenSheet?: (sheetId: string) => void
    eagerImages?: boolean
    gfmTables: GfmTable[]
  }
): Components => {
  const isPdf = mode === 'pdf'
  const {
    onEditDrawing,
    editDrawingLabel,
    onEditTable,
    editTableLabel,
    onOpenSheet,
    eagerImages,
    gfmTables,
  } = options

  return {
    h1: ({ children, node, level, className, ...props }) => (
      <h1
        {...props}
        className={`${
          isPdf ? 'text-2xl' : 'text-3xl'
        } font-bold text-gray-900 mb-4 mt-6 first:mt-0 break-words ${className ?? ''}`}
      >
        {children}
      </h1>
    ),
    h2: ({ children, node, level, className, ...props }) => (
      <h2
        {...props}
        className={`text-2xl font-bold text-gray-900 mb-3 mt-6 break-words ${className ?? ''}`}
      >
        {children}
      </h2>
    ),
    h3: ({ children, node, level, className, ...props }) => (
      <h3
        {...props}
        className={`text-xl font-bold text-gray-900 mb-2 mt-4 break-words ${className ?? ''}`}
      >
        {children}
      </h3>
    ),
    h4: ({ children, node, level, className, ...props }) => (
      <h4
        {...props}
        className={`text-lg font-semibold text-gray-900 mb-2 mt-4 break-words ${
          className ?? ''
        }`}
      >
        {children}
      </h4>
    ),
    h5: ({ children, node, level, className, ...props }) => (
      <h5
        {...props}
        className={`text-base font-semibold text-gray-900 mb-2 mt-3 break-words ${
          className ?? ''
        }`}
      >
        {children}
      </h5>
    ),
    h6: ({ children, node, level, className, ...props }) => (
      <h6
        {...props}
        className={`text-sm font-semibold text-gray-600 mb-2 mt-3 break-words ${
          className ?? ''
        }`}
      >
        {children}
      </h6>
    ),
    p: ({ children }) => (
      <p className="text-gray-700 mb-4 leading-relaxed break-words">{children}</p>
    ),
    ul: ({ children, className }) => (
      <ul
        className={`${
          className?.includes('contains-task-list') ? 'list-none pl-1' : 'list-disc pl-6'
        } mb-4 space-y-1`}
      >
        {children}
      </ul>
    ),
    ol: ({ children, start }) => (
      <ol start={start} className="list-decimal pl-6 mb-4 space-y-1">
        {children}
      </ol>
    ),
    li: ({ children, className }) => (
      <li className={`text-gray-700 break-words ${className ?? ''}`}>{children}</li>
    ),
    code: ({ children, className, inline, node, ...props }) => {
      const language = /language-([\w-]+)/.exec(className ?? '')?.[1]?.toLowerCase()
      if (!inline && language === 'mermaid') {
        return <MermaidDiagram chart={textFromChildren(children).trim()} />
      }

      const sheetProps = props as Record<string, unknown>
      const sheetId = sheetProps['data-sheet-id'] ?? sheetProps.dataSheetId
      if (!inline && language === 'sheet' && typeof sheetId === 'string') {
        const rawRange = sheetProps['data-sheet-range'] ?? sheetProps.dataSheetRange
        return (
          <SheetEmbed
            sheetId={sheetId}
            range={typeof rawRange === 'string' ? rawRange : null}
            fallback={textFromChildren(children)}
            mode={mode}
            interactive={!isPdf && Boolean(onOpenSheet)}
            onOpenSheet={onOpenSheet}
          />
        )
      }

      const isInline = inline ?? !className
      if (isInline) {
        return (
          <code
            {...props}
            className="bg-gray-100 text-gray-800 px-1.5 py-0.5 rounded text-[0.9em] font-mono break-words"
          >
            {children}
          </code>
        )
      }
      return (
        <code
          {...props}
          className={`block text-sm text-gray-800 font-mono whitespace-pre-wrap break-words ${
            className ?? ''
          }`}
        >
          {children}
        </code>
      )
    },
    pre: ({ children, node }) => {
      const firstChild = node.children[0]
      const codeClassName =
        firstChild && firstChild.type === 'element'
          ? String(firstChild.properties?.className ?? '')
          : ''
      if (codeClassName.includes('language-mermaid')) {
        return <div className="mermaid-block my-4">{children}</div>
      }
      if (
        codeClassName.includes('language-sheet') &&
        firstChild?.type === 'element' &&
        (firstChild.properties?.['data-sheet-id'] ?? firstChild.properties?.dataSheetId)
      ) {
        return <>{children}</>
      }
      return (
        <pre className="bg-gray-100 p-4 rounded-lg overflow-x-auto mb-4 text-sm leading-relaxed">
          {children}
        </pre>
      )
    },
    blockquote: ({ children }) => (
      <blockquote className="border-l-4 border-gray-300 pl-4 italic text-gray-600 mb-4">
        {children}
      </blockquote>
    ),
    a: ({ children, href, className, node, ...props }) => {
      const isAnchorLink = typeof href === 'string' && href.startsWith('#')
      return (
        <a
          {...props}
          href={href}
          className={`text-blue-600 underline break-all ${className ?? ''}`}
          target={isAnchorLink ? undefined : '_blank'}
          rel={isAnchorLink ? undefined : 'noopener noreferrer'}
        >
          {children}
        </a>
      )
    },
    strong: ({ children }) => (
      <strong className="font-bold text-gray-900">{children}</strong>
    ),
    em: ({ children }) => <em className="italic text-gray-700">{children}</em>,
    del: ({ children }) => <del className="text-gray-500">{children}</del>,
    hr: () => <hr className="my-6 border-t border-gray-300" />,
    img: ({ src, alt, node, ...props }) => {
      const labelProps = props as { 'data-drawing-label'?: unknown; dataDrawingLabel?: unknown }
      const rawLabel = labelProps['data-drawing-label'] ?? labelProps.dataDrawingLabel
      const drawingLabel =
        typeof rawLabel === 'string' && isDrawingLabel(rawLabel) ? rawLabel : null
      const imageClassName = isPdf ? 'max-w-full h-auto rounded my-4' : 'block max-w-full h-auto rounded'
      const image = (
        <img
          {...props}
          src={src}
          alt={alt ?? ''}
          className={imageClassName}
          loading={isPdf || eagerImages ? 'eager' : 'lazy'}
          crossOrigin="anonymous"
        />
      )
      if (
        isPdf ||
        !onEditDrawing ||
        !drawingLabel ||
        typeof src !== 'string' ||
        !src.startsWith('data:image/png;base64,')
      ) {
        return image
      }
      return (
        <button
          type="button"
          onClick={() => onEditDrawing(drawingLabel)}
          aria-label={editDrawingLabel ? `${editDrawingLabel}: ${alt ?? ''}` : undefined}
          title={editDrawingLabel}
          data-drawing-edit={drawingLabel}
          className="group relative my-4 block max-w-full cursor-pointer rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {image}
          <span className="pointer-events-none absolute right-2 top-2 rounded bg-black/70 px-2 py-1 text-xs font-medium text-white shadow-sm">
            {editDrawingLabel}
          </span>
        </button>
      )
    },
    table: ({ children, node }) => {
      const offset = node?.position?.start?.offset
      const table =
        typeof offset === 'number'
          ? gfmTables.find((candidate) => candidate.start === offset)
          : undefined
      return (
        <div className="mb-4">
          {!isPdf && table && onEditTable && (
            <div className="mb-1 flex justify-end">
              <button
                type="button"
                data-edit-gfm-table={table.start}
                onClick={() => onEditTable(table)}
                className="rounded border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
              >
                {editTableLabel}
              </button>
            </div>
          )}
          <div className={isPdf ? undefined : 'overflow-x-auto'}>
            <table className="w-full border-collapse text-sm">{children}</table>
          </div>
        </div>
      )
    },
    thead: ({ children }) => <thead className="bg-gray-50">{children}</thead>,
    tbody: ({ children }) => <tbody>{children}</tbody>,
    tr: ({ children }) => <tr className="border-b border-gray-200">{children}</tr>,
    th: ({ children, style, node, isHeader, ...props }) => (
      <th
        {...props}
        style={style}
        className="border border-gray-300 px-3 py-2 text-left font-semibold text-gray-900 break-words"
      >
        {children}
      </th>
    ),
    td: ({ children, style, node, isHeader, ...props }) => (
      <td
        {...props}
        style={style}
        className="border border-gray-300 px-3 py-2 text-gray-700 align-top break-words"
      >
        {children}
      </td>
    ),
    sup: ({ children }) => (
      <sup className="text-[0.75em] align-super">{children}</sup>
    ),
    sub: ({ children }) => (
      <sub className="text-[0.75em] align-sub">{children}</sub>
    ),
    kbd: ({ children }) => (
      <kbd className="rounded border border-gray-300 bg-gray-100 px-1.5 py-0.5 font-mono text-[0.85em] text-gray-800">
        {children}
      </kbd>
    ),
    mark: ({ children }) => (
      <mark className="bg-yellow-200 px-0.5 text-inherit">{children}</mark>
    ),
  }
}

const MarkdownDocument = ({
  content,
  mode = 'preview',
  onEditDrawing,
  onEditTable,
  onOpenSheet,
  eagerImages = false,
}: MarkdownDocumentProps) => {
  const { t } = useTranslation()
  const empty = !content.trim()
  const parseableContent = useMemo(() => normalizeGfmTableLeadIns(content), [content])
  const gfmTables = useMemo(
    () => (onEditTable ? findGfmTables(parseableContent) : []),
    [parseableContent, onEditTable]
  )
  const editDrawingLabel = onEditDrawing ? t('drawing.editFromDocument') : undefined
  const editTableLabel = t('sheets.editTable')
  // Keep renderer identities stable: scroll-only parent rerenders must not
  // remount Mermaid (it would flash back to loading and resize the scroll box).
  const components = useMemo(
    () =>
      createComponents(mode, {
        onEditDrawing,
        editDrawingLabel,
        onEditTable,
        editTableLabel,
        onOpenSheet,
        eagerImages,
        gfmTables,
      }),
    [
      mode,
      onEditDrawing,
      editDrawingLabel,
      onEditTable,
      editTableLabel,
      onOpenSheet,
      eagerImages,
      gfmTables,
    ]
  )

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
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          rehypePlugins={rehypePlugins}
          components={components}
          transformImageUri={transformImageUri}
        >
          {parseableContent}
        </ReactMarkdown>
      )}
    </div>
  )
}

export default MarkdownDocument
