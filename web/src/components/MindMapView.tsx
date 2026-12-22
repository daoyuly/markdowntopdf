import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, Maximize2 } from 'lucide-react'
import { builtInPlugins, Transformer } from 'markmap-lib'
import { Markmap } from 'markmap-view'
import type { IPureNode } from 'markmap-common'

interface MindMapViewProps {
  content: string
  documentName: string
}

type MindMapNode = IPureNode

// Only keep frontmatter stripping from the markmap plugins. Raw HTML is
// disabled so document content cannot inject markup into the SVG; code/math
// are deliberately shown as plain text in this outline view.
const transformer = new Transformer(builtInPlugins.filter((plugin) => plugin.name === 'frontmatter'))
transformer.md.set({ html: false })

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })

/** Markmap wraps bullet lists in empty container nodes. Lift their children
 * so the visual tree only contains readable labels. */
const flattenNode = (node: MindMapNode): MindMapNode[] => {
  const children = (node.children ?? []).flatMap(flattenNode)
  if (!node.content.trim()) return children
  return [{ ...node, children }]
}

const buildMindMapData = (content: string, documentName: string): MindMapNode | null => {
  if (!content.trim()) return null
  const { root } = transformer.transform(content, {})
  const nodes = flattenNode(root)
  if (nodes.length === 0) {
    return { content: escapeHtml(documentName.trim() || 'Markdown'), children: [] }
  }
  if (nodes.length === 1) return nodes[0]
  return {
    content: escapeHtml(documentName.trim() || 'Markdown'),
    children: nodes,
  }
}

const MindMapView = ({ content, documentName }: MindMapViewProps) => {
  const { t } = useTranslation()
  const svgRef = useRef<SVGSVGElement>(null)
  const mapRef = useRef<Markmap | null>(null)
  const [error, setError] = useState(false)

  const data = useMemo(() => {
    try {
      return buildMindMapData(content, documentName)
    } catch {
      return undefined
    }
  }, [content, documentName])

  useEffect(() => {
    const svg = svgRef.current
    if (!svg || !data) return undefined
    setError(false)
    try {
      const map = Markmap.create(
        svg,
        {
          autoFit: true,
          duration: 220,
          fitRatio: 0.9,
          maxWidth: 320,
          spacingHorizontal: 64,
          spacingVertical: 6,
          paddingX: 10,
        },
        data
      )
      mapRef.current = map
      return () => {
        mapRef.current = null
        map.destroy()
      }
    } catch {
      setError(true)
      return undefined
    }
  }, [data])

  const handleFit = () => {
    void mapRef.current?.fit()
  }

  const handleDownload = () => {
    const svg = svgRef.current
    if (!svg) return
    const clone = svg.cloneNode(true) as SVGSVGElement
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    const viewBox = svg.viewBox.baseVal
    if (viewBox.width && viewBox.height) {
      clone.setAttribute('width', String(Math.ceil(viewBox.width)))
      clone.setAttribute('height', String(Math.ceil(viewBox.height)))
    }
    const xml = new XMLSerializer().serializeToString(clone)
    const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${(documentName.trim() || 'mindmap').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.svg`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const empty = !content.trim()
  const hasError = error || data === undefined

  return (
    <div className="flex h-full min-h-0 flex-col bg-white" data-testid="mindmap-view">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-4 py-2">
        <p className="min-w-0 flex-1 text-xs leading-5 text-gray-500">{t('mindmap.hint')}</p>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleFit}
            disabled={!data || hasError}
            className="inline-flex items-center gap-1.5 rounded border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Maximize2 size={13} aria-hidden="true" />
            {t('mindmap.fit')}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!data || hasError}
            className="inline-flex items-center gap-1.5 rounded border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download size={13} aria-hidden="true" />
            {t('mindmap.downloadSvg')}
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {empty ? (
          <div className="flex h-full items-center justify-center px-6 text-sm text-gray-500">
            {t('markdown.empty')}
          </div>
        ) : hasError ? (
          <div className="flex h-full items-center justify-center px-6 text-sm text-red-600" role="alert">
            {t('mindmap.error')}
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox="0 0 800 600"
            className="block h-full w-full"
            role="img"
            aria-label={t('mindmap.title')}
            data-testid="mindmap-svg"
          />
        )}
      </div>
    </div>
  )
}

export default MindMapView
