import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import './ShanyeMap.css'
import { CornerUpLeft, Download, Maximize2, Pencil, Plus, Trash2 } from 'lucide-react'
import { builtInPlugins, Transformer } from 'markmap-lib'
import { Markmap } from 'markmap-view'
import type { INode, IPureNode } from 'markmap-common'
import {
  addMindMapChild,
  deleteMindMapNode,
  getHeadingSectionEnds,
  getMindMapNodeSource,
  replaceMindMapNodeText,
  type MindMapChildKind,
  type MindMapNodeSource,
} from '../utils/mindmapEditing'

interface MindMapViewProps {
  documentId: string
  snapshots: Map<string, MindMapSnapshot>
  content: string
  documentName: string
  onChange: (content: string) => void
  onLocate?: (offset: number) => void
}

type MindMapNode = IPureNode

interface MindMapNodeDialog {
  mode: 'edit' | 'add'
  source: MindMapNodeSource
}

// Keep frontmatter stripping and the source-line metadata needed for editing.
// Raw HTML stays disabled so document content cannot inject markup into the SVG.
const transformer = new Transformer(
  builtInPlugins.filter((plugin) => plugin.name === 'frontmatter' || plugin.name === 'sourceLines')
)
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


const normalizedNodeLabel = (content: string) =>
  content.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()

// Keep only branch labels and interaction state, never the rendered map or table HTML.
export interface MindMapSnapshot {
  label: string
  folded: boolean
  branches: MindMapSnapshot[]
  selectedTable?: { index: number; count: number }
}

const captureSnapshot = (node: INode, selected?: INode): MindMapSnapshot => {
  const tables = node.children.filter(child => child.payload?.tag === 'table')
  const index = tables.findIndex(child => child === selected)
  return {
    label: normalizedNodeLabel(node.content),
    folded: Boolean(node.payload?.fold),
    branches: node.children.filter(child => child.children.length).map(child => captureSnapshot(child, selected)),
    selectedTable: index < 0 ? undefined : { index, count: tables.length },
  }
}

const restoreSnapshot = (root: MindMapNode, snapshot?: MindMapSnapshot) => {
  let selectedPath: number[] | undefined
  const visit = (node: MindMapNode, previous: MindMapSnapshot | undefined, path: number[] | undefined) => {
    // Markmap's initialExpandLevel would overwrite manually expanded descendants.
    const folded = previous?.folded ?? (node !== root || Boolean(node.payload?.fold))
    node.payload = { ...node.payload, fold: folded ? 1 : 0 }
    const branches = node.children.filter(child => child.children.length)
    const saved = previous?.branches ?? []
    const labels = branches.map(child => normalizedNodeLabel(child.content))
    // Match by name within each parent, consuming duplicate labels in order.
    // A renamed branch can retain its slot if no sibling took its old name.
    const byLabel = new Map<string, MindMapSnapshot[]>()
    for (const branch of saved) {
      const matches = byLabel.get(branch.label) ?? []
      matches.push(branch)
      byLabel.set(branch.label, matches)
    }
    branches.forEach((child, index) => {
      let match = byLabel.get(labels[index])?.shift()
      if (!match && saved.length === branches.length && !labels.includes(saved[index].label)) {
        match = saved[index]
      }
      visit(child, match, path && !folded ? [...path, node.children.indexOf(child)] : undefined)
    })
    if (path && !folded && previous?.selectedTable) {
      const tables = node.children.filter(child => child.payload?.tag === 'table')
      const { index, count } = previous.selectedTable
      if (tables.length === count) selectedPath = [...path, node.children.indexOf(tables[index])]
    }
  }
  visit(root, snapshot, [])
  return selectedPath
}

const nodeLabelCounts = (root: MindMapNode | null): Map<string, number> => {
  const counts = new Map<string, number>()
  if (!root) return counts
  const visit = (nodes: MindMapNode[]) => {
    for (const node of nodes) {
      const label = normalizedNodeLabel(node.content)
      counts.set(label, (counts.get(label) ?? 0) + 1)
      visit(node.children)
    }
  }
  visit(flattenNode(root))
  return counts
}

const keepsAllNodesAndAddsOne = (before: MindMapNode | null, after: MindMapNode | null) => {
  if (!before || !after) return false
  const beforeCounts = nodeLabelCounts(before)
  const afterCounts = nodeLabelCounts(after)
  const beforeTotal = Array.from(beforeCounts.values()).reduce((sum, count) => sum + count, 0)
  const afterTotal = Array.from(afterCounts.values()).reduce((sum, count) => sum + count, 0)
  if (afterTotal !== beforeTotal + 1) return false
  for (const [label, count] of beforeCounts) {
    if ((afterCounts.get(label) ?? 0) < count) return false
  }
  return true
}

interface MarkmapDataNode extends SVGGElement {
  __data__?: INode
}

const getNodeFromTarget = (target: EventTarget | null): INode | null => {
  if (!(target instanceof Element)) return null
  const group = target.closest('.markmap-node') as MarkmapDataNode | null
  return group?.__data__ ?? null
}

const MindMapView = ({ content, documentName, documentId, snapshots, onChange, onLocate }: MindMapViewProps) => {
  const { t } = useTranslation()
  const svgRef = useRef<SVGSVGElement>(null)
  const mapRef = useRef<Markmap | null>(null)
  const [error, setError] = useState(false)
  const [selectedNode, setSelectedNode] = useState<INode | null>(null)
  const [dialog, setDialog] = useState<MindMapNodeDialog | null>(null)
  const [draft, setDraft] = useState('')
  const [dialogError, setDialogError] = useState(false)

  const data = useMemo(() => {
    try {
      return buildMindMapData(content, documentName)
    } catch {
      return undefined
    }
  }, [content, documentName])

  const headingSectionEnds = useMemo(() => {
    try {
      return getHeadingSectionEnds(transformer.md.parse(content, {}), content.split('\n').length)
    } catch {
      return undefined
    }
  }, [content])

  useEffect(() => {
    setSelectedNode(null)
    const svg = svgRef.current
    if (data === null) snapshots.delete(documentId)
    if (!svg || !data) return undefined
    setError(false)
    setDialog(null)
    try {
      const selectedPath = restoreSnapshot(data, snapshots.get(documentId))
      const map = Markmap.create(
        svg,
        {
          autoFit: true,
          duration: 220,
          fitRatio: 0.9,
          maxWidth: 320,
          initialExpandLevel: -1,
          spacingHorizontal: 64,
          spacingVertical: 18,
          color: () => '#809d90',
          paddingX: 10,
        },
        data
      )
      mapRef.current = map
      if (selectedPath && map.state.data) {
        const table = selectedPath.reduce((node, index) => node.children[index], map.state.data)
        if (table) {
          setSelectedNode(table)
          void map.setHighlight(table).catch(() => undefined)
        }
      }
      return () => {
        if (map.state.data) snapshots.set(documentId, captureSnapshot(map.state.data, map.state.highlight))
        mapRef.current = null
        map.destroy()
      }
    } catch {
      setError(true)
      return undefined
    }
  }, [data, documentId, snapshots])

  useEffect(() => {
    if (!dialog) return undefined
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDialog(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [dialog])

  const selectedSource = useMemo(
    () => (selectedNode ? getMindMapNodeSource(content, selectedNode.payload, headingSectionEnds) : null),
    [selectedNode, content, headingSectionEnds]
  )

  // Tables and other non-editable blocks still carry source-line metadata.
  const sourceLines = selectedNode?.payload?.lines
  const sourceLine = selectedSource?.startLine ??
    (typeof sourceLines === 'string' && /^\d+,\d+$/.test(sourceLines) ? parseInt(sourceLines, 10) : null)

  const selectedIsRoot = Boolean(
    selectedNode && mapRef.current?.state.data?.state.id === selectedNode.state.id
  )
  const canAddChild = Boolean(
    selectedSource &&
      (selectedSource.kind === 'listItem' || (selectedSource.level ?? 0) < 6)
  )

  const highlight = (node: INode | null) => {
    const map = mapRef.current
    if (!map) return
    try {
      void map.setHighlight(node).catch(() => undefined)
    } catch {
      // The map can be torn down while a delayed highlight is queued.
    }
  }

  const clearSelection = () => {
    setSelectedNode(null)
    highlight(null)
  }

  const handleSvgClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const node = getNodeFromTarget(event.target)
    if (!node?.payload?.lines) {
      clearSelection()
      return
    }
    setSelectedNode(node)
    highlight(node)
  }

  const openEditDialog = (node: INode, source: MindMapNodeSource) => {
    setSelectedNode(node)
    highlight(node)
    setDialog({ mode: 'edit', source })
    setDraft(source.text)
    setDialogError(false)
  }

  const handleSvgDoubleClickCapture = (event: React.MouseEvent<SVGSVGElement>) => {
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('circle, a')) return
    const node = getNodeFromTarget(event.target)
    if (!node) return
    const source = getMindMapNodeSource(content, node.payload, headingSectionEnds)
    if (!source) return
    event.preventDefault()
    openEditDialog(node, source)
  }

  const openSelectedEdit = () => {
    if (!selectedNode || !selectedSource) return
    openEditDialog(selectedNode, selectedSource)
  }

  const openSelectedAdd = () => {
    if (!selectedSource || !canAddChild) return
    setDialog({ mode: 'add', source: selectedSource })
    setDraft('')
    setDialogError(false)
  }

  const handleDeleteSelected = () => {
    if (!selectedNode || !selectedSource || selectedIsRoot) return
    const label = selectedSource.text.trim() || selectedSource.prefix.trim()
    if (!window.confirm(t('mindmap.deleteConfirm', { title: label }))) return
    const next = deleteMindMapNode(content, selectedSource)
    onChange(next)
    setSelectedNode(null)
  }

  const handleDialogSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!dialog) return
    let next: string | null = null
    if (dialog.mode === 'edit') {
      next = replaceMindMapNodeText(content, dialog.source, draft)
    } else {
      const before = buildMindMapData(content, documentName)
      const kinds: MindMapChildKind[] =
        dialog.source.kind === 'listItem' ? ['listItem'] : ['heading', 'listItem']
      for (const kind of kinds) {
        const candidate = addMindMapChild(content, dialog.source, draft, kind)
        if (candidate === null) continue
        const after = buildMindMapData(candidate, documentName)
        if (keepsAllNodesAndAddsOne(before, after)) {
          next = candidate
          break
        }
      }
    }
    if (next === null) {
      setDialogError(true)
      return
    }
    setDialog(null)
    setSelectedNode(null)
    if (next !== content) onChange(next)
  }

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
  const actionClass =
    'inline-flex items-center gap-1.5 whitespace-nowrap rounded border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50'

  return (
    <div className="shanye-map flex h-full min-h-0 flex-col" data-testid="mindmap-view">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-4 py-2">
        <p className="hidden min-w-0 flex-1 text-xs leading-5 text-gray-500 md:block">{t('mindmap.hint')}</p>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {onLocate && sourceLine !== null && (
            <button
              type="button"
              data-testid="mindmap-locate"
              className={actionClass}
              onClick={() => {
                const lines = content.split('\n', sourceLine)
                const offset = lines.reduce((pos, line) => pos + line.length + 1, 0)
                onLocate(offset + (selectedSource?.prefix.length ?? 0))
              }}
            >
              <CornerUpLeft size={13} aria-hidden="true" />
              {t('editor.editor')}
            </button>
          )}
          <button
            type="button"
            onClick={openSelectedEdit}
            disabled={!selectedSource}
            title={t('mindmap.editNode')}
            className={actionClass}
          >
            <Pencil size={13} aria-hidden="true" />
            {t('mindmap.editNode')}
          </button>
          <button
            type="button"
            onClick={openSelectedAdd}
            disabled={!selectedNode || !canAddChild}
            title={t('mindmap.addChild')}
            className={actionClass}
          >
            <Plus size={13} aria-hidden="true" />
            {t('mindmap.addChild')}
          </button>
          <button
            type="button"
            onClick={handleDeleteSelected}
            disabled={!selectedSource || selectedIsRoot}
            title={t('mindmap.deleteNode')}
            className={actionClass}
          >
            <Trash2 size={13} aria-hidden="true" />
            {t('mindmap.deleteNode')}
          </button>
          <button
            type="button"
            onClick={handleFit}
            disabled={!data || hasError}
            className={actionClass}
          >
            <Maximize2 size={13} aria-hidden="true" />
            {t('mindmap.fit')}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!data || hasError}
            className={actionClass}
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
            width="800"
            height="600"
            className="block h-full w-full"
            role="img"
            aria-label={t('mindmap.title')}
            data-testid="mindmap-svg"
            onClick={handleSvgClick}
            onDoubleClickCapture={handleSvgDoubleClickCapture}
          />
        )}
      </div>

      {dialog && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDialog(null)
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="mindmap-node-dialog-title"
            className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl"
            onSubmit={handleDialogSubmit}
          >
            <h2 id="mindmap-node-dialog-title" className="text-lg font-semibold text-gray-900">
              {dialog.mode === 'edit' ? t('mindmap.editNode') : t('mindmap.addChild')}
            </h2>
            <p className="mt-1 text-sm text-gray-500">{t('mindmap.dialogHint')}</p>
            <label htmlFor="mindmap-node-content" className="mt-4 block text-sm font-medium text-gray-700">
              {t('mindmap.nodeContent')}
            </label>
            <input
              id="mindmap-node-content"
              type="text"
              autoFocus
              dir="auto"
              value={draft}
              placeholder={t('mindmap.nodeContentPlaceholder')}
              onChange={(event) => {
                setDraft(event.target.value)
                setDialogError(false)
              }}
              className="input-field mt-1 w-full"
            />
            {dialogError && (
              <p role="alert" className="mt-2 text-sm text-red-600">
                {t('mindmap.saveFailed')}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="px-3 py-2 rounded-md bg-gray-100 text-sm text-gray-700 hover:bg-gray-200"
              >
                {t('mindmap.cancel')}
              </button>
              <button
                type="submit"
                disabled={!draft.trim()}
                className="px-3 py-2 rounded-md bg-blue-600 text-sm text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t('mindmap.save')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

export default MindMapView
