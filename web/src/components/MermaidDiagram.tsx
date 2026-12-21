import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

type MermaidApi = typeof import('mermaid')['default']
type DiagramStatus = 'loading' | 'loaded' | 'error'

let mermaidPromise: Promise<MermaidApi> | null = null
let renderSequence = 0

const loadMermaid = (): Promise<MermaidApi> => {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((module) => {
      const mermaid = module.default
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'neutral',
        // SVG text labels (instead of foreignObject HTML) also survive the
        // html2canvas-based PDF export.
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        class: { htmlLabels: false },
        fontFamily:
          '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", Arial, sans-serif',
      })
      return mermaid
    })
  }
  return mermaidPromise
}

interface MermaidDiagramProps {
  chart: string
}

const MermaidDiagram = ({ chart }: MermaidDiagramProps) => {
  const { t } = useTranslation()
  const [status, setStatus] = useState<DiagramStatus>('loading')
  const [svg, setSvg] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const sequenceRef = useRef(0)

  useEffect(() => {
    let cancelled = false

    setStatus('loading')
    setSvg('')
    setErrorMessage('')

    const renderDiagram = async () => {
      try {
        const mermaid = await loadMermaid()
        sequenceRef.current += 1
        renderSequence += 1
        const id = `mdp-mermaid-${Date.now().toString(36)}-${sequenceRef.current}-${renderSequence}`
        const result = await mermaid.render(id, chart)
        if (cancelled) return
        setSvg(result.svg)
        setStatus('loaded')
      } catch (error) {
        if (cancelled) return
        setErrorMessage(error instanceof Error ? error.message : String(error))
        setStatus('error')
      }
    }

    void renderDiagram()
    return () => {
      cancelled = true
    }
  }, [chart])

  if (status === 'loaded') {
    return (
      <div
        className="mermaid-diagram my-4 flex justify-center overflow-x-auto"
        data-mermaid-state="loaded"
        // Mermaid's output is generated locally from the diagram source and
        // sanitised by Mermaid itself (securityLevel: 'strict').
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    )
  }

  if (status === 'error') {
    return (
      <div
        className="mermaid-diagram mermaid-diagram--error my-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        data-mermaid-state="error"
        role="alert"
      >
        <p className="font-medium">{t('markdown.diagramError')}</p>
        {errorMessage && (
          <pre className="mt-2 whitespace-pre-wrap text-xs">{errorMessage}</pre>
        )}
      </div>
    )
  }

  return (
    <div
      className="mermaid-diagram my-4 flex min-h-[2rem] justify-center"
      data-mermaid-state="loading"
      aria-busy="true"
    />
  )
}

export default MermaidDiagram
