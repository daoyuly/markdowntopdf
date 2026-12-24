import { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { flushWorkspaceSave, useEditorStore } from '../stores/editorStore'
import {
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  useFontScaleStore,
} from '../stores/fontScaleStore'
import { DEFAULT_DOCUMENT_TITLE } from '../utils/localDocuments'
import { setActiveEditorView } from '../utils/editorSelection'
import {
  WEB_LMSTUDIO_CHANNEL,
  buildWebLmStudioUrl,
  chooseWebLmStudioTarget,
  createWebLmStudioSessionId,
  getWebLmStudioEditorId,
  isWebLmStudioBridgeMessage,
  type WebLmStudioApplyResult,
  type WebLmStudioContextUpdate,
  type WebLmStudioHandoff,
} from '../utils/webLmStudioLink'
import {
  buildImageReferenceInsertion,
  createPastedImageLabel,
  getClipboardImageFiles,
  MAX_PASTED_IMAGE_BYTES,
  readImageFileAsDataUrl,
} from '../utils/pasteImage'
import { shouldConvertClipboardHtml } from '../utils/clipboardPaste'
import { replaceDrawingReferenceData } from '../utils/drawingReferences'
import {
  toggleBullet,
  toggleHeading,
  toggleOrderedList,
  toggleQuote,
} from '../utils/markdownLineTools'
import './ShanyeEditor.css'
import { tags } from '@lezer/highlight'
import FileUploader from './FileUploader'
import EditorHeader from './EditorHeader'
import type { MindMapSnapshot } from './MindMapView'
import { EditorView } from '@codemirror/view'
import { EditorSelection, EditorState } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { HighlightStyle, syntaxHighlighting, foldGutter, indentOnInput, bracketMatching, foldKeymap } from '@codemirror/language'
import { lineNumbers, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightActiveLine, keymap as cmKeymap } from '@codemirror/view'
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { lintKeymap } from '@codemirror/lint'
import { 
  Bold, 
  Italic, 
  List, 
  ListOrdered, 
  Quote, 
  Code, 
  Link, 
  Image, 
  Heading1, 
  Heading2, 
  Heading3,
  Minus,
  Network,
  PencilRuler,
  Presentation,
  SeparatorHorizontal,
  Sparkles,
  Table2,
  Type,
  BookOpen,
  PenLine,
  Maximize2,
  Minimize2,
  Grid
} from 'lucide-react'
import SheetPickerModal from './SheetPickerModal'
import LazyLoadBoundary from './LazyLoadBoundary'
import { useSheetStore } from '../stores/sheetStore'
import type { GfmTable, GfmTableAlignment } from '../utils/gfmTables'

const manuscriptStyle = HighlightStyle.define([
  { tag: tags.heading1, class: 'manuscript-title' },
  { tag: [tags.heading2, tags.heading3], class: 'manuscript-heading' },
  { tag: tags.processingInstruction, class: 'manuscript-marker' },
  { tag: tags.monospace, class: 'manuscript-code' },
])

const loadMarkdownPreview = () => import('./MarkdownPreview')
const loadDrawingModal = () => import('./DrawingModal')
const loadMindMapView = () => import('./MindMapView')
const loadSlidesView = () => import('./SlidesView')
const loadGfmTableEditorModal = () => import('./GfmTableEditorModal')

const MarkdownPreview = lazy(loadMarkdownPreview)
const DrawingModal = lazy(loadDrawingModal)
const MindMapView = lazy(loadMindMapView)
const SlidesView = lazy(loadSlidesView)
const GfmTableEditorModal = lazy(loadGfmTableEditorModal)

/** Start fetching a lazy view as soon as a pointer/keyboard user shows intent.
 * Errors are handled by the actual lazy view when the user opens it. */
const prefetchView = (load: () => Promise<unknown>) => {
  void load().catch(() => undefined)
}

// Same as CodeMirror's selectLine command, but without the trailing line
// break, so the cursor stays on the selected line instead of moving to the
// start of the next line.
const selectLineContent = (view: EditorView): boolean => {
  const { state } = view
  const ranges = state.selection.ranges.map((range) => {
    const firstLine = state.doc.lineAt(range.from)
    const lastLine = state.doc.lineAt(range.to)
    return EditorSelection.range(firstLine.from, lastLine.to)
  })
  view.dispatch({
    selection: EditorSelection.create(ranges),
    scrollIntoView: true,
  })
  return true
}

// Insert a block at `pos`, adding the blank lines Markdown needs around it.
const createInsertionChange = (document: string, pos: number, text: string) => {
  const prefix = pos > 0 && document[pos - 1] !== '\n' ? '\n\n' : ''
  const suffix = pos < document.length && document[pos] !== '\n' ? '\n' : ''
  return { from: pos, to: pos, insert: `${prefix}${text}${suffix}` }
}

interface DrawingSession {
  mode: 'new' | 'edit'
  label: string
}

const createDrawingLabel = () =>
  `mdp-drawing-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

interface PendingToolbarPlaceholder {
  start: number
  end: number
  placeholderFrom: number
  placeholderTo: number
  text: string
}

interface PendingDocumentChange {
  from: number
  to: number
  insert: string
}

type GfmEditSession = GfmTable & { source: string }

interface EditorProps {
  sidebarOpen: boolean
  onOpenSidebar: () => void
}

const Editor = ({ sidebarOpen, onOpenSidebar }: EditorProps) => {
  const { t } = useTranslation()
  const { content, documentName, setContent, addDocument, activeDocumentId } = useEditorStore()
  const createdAt = useEditorStore(state =>
    state.documents.find(d => d.id === state.activeDocumentId)?.createdAt
  )
  const created = createdAt === undefined ? null : new Date(createdAt)
  const [formatOpen, setFormatOpen] = useState(false)
  const locateRef = useRef<number | null>(null)
  const fontScale = useFontScaleStore((state) => state.scale)
  const [viewMode, setViewMode] = useState<'editor' | 'preview' | 'mindmap' | 'slides'>('editor')
  const isPreview = viewMode === 'preview'
  const [mindMapSnapshots] = useState(() => new Map<string, MindMapSnapshot>())
  const workspaceRef = useRef<HTMLDivElement>(null)
  const openSlides = async () => {
    setViewMode('slides')
    // Keep the user gesture even when the slides module is still loading.
    if (document.fullscreenElement) return
    try {
      await workspaceRef.current?.requestFullscreen?.({ navigationUI: 'hide' })
    } catch {
      // The fixed workspace still fills the viewport when fullscreen is denied.
    }
  }

  useEffect(() => {
    if (viewMode === 'slides') return
    const exitSlidesFullscreen = () => {
      if (workspaceRef.current && document.fullscreenElement === workspaceRef.current) {
        void document.exitFullscreen().catch(() => undefined)
      }
    }
    exitSlidesFullscreen()
    // A pending request can finish after the user has already left slides.
    document.addEventListener('fullscreenchange', exitSlidesFullscreen)
    return () => document.removeEventListener('fullscreenchange', exitSlidesFullscreen)
  }, [viewMode])

  const [isFullscreen, setIsFullscreen] = useState(false)
  const [drawingSession, setDrawingSession] = useState<DrawingSession | null>(null)
  const [pasteNotice, setPasteNotice] = useState<string | null>(null)
  const pasteNoticeTimerRef = useRef<number | null>(null)
  const [webLmStudioNotice, setWebLmStudioNotice] = useState<string | null>(null)
  const webLmStudioNoticeTimerRef = useRef<number | null>(null)
  const [sheetNotice, setSheetNotice] = useState<string | null>(null)
  const sheetNoticeTimerRef = useRef<number | null>(null)
  const [sheetPickerOpen, setSheetPickerOpen] = useState(false)
  const [gfmEditTable, setGfmEditTable] = useState<GfmEditSession | null>(null)

  // An imported or newly selected document opens ready to write, even from slides.
  useEffect(() => {
    setViewMode('editor')
    setGfmEditTable(null)
    setDrawingSession(null)
  }, [activeDocumentId])

  const pastedImageHandlerRef = useRef<((view: EditorView, files: File[]) => void) | null>(null)
  const pastedHtmlHandlerRef = useRef<((view: EditorView, html: string, plainText: string) => void) | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const editorViewRef = useRef<EditorView | null>(null)
  const editorDocIdRef = useRef<string | null>(null)
  const editorStateCacheRef = useRef(new Map<string, EditorState>())
  const editorScrollCacheRef = useRef(new Map<string, number>())
  const pendingToolbarPlaceholderRef = useRef<PendingToolbarPlaceholder | null>(null)
  const pendingDocumentChangeRef = useRef<PendingDocumentChange | null>(null)
  const skipNextEditorSyncRef = useRef(false)

  useEffect(
    () => () => {
      if (pasteNoticeTimerRef.current !== null) window.clearTimeout(pasteNoticeTimerRef.current)
      if (webLmStudioNoticeTimerRef.current !== null) {
        window.clearTimeout(webLmStudioNoticeTimerRef.current)
      }
      if (sheetNoticeTimerRef.current !== null) window.clearTimeout(sheetNoticeTimerRef.current)
    },
    []
  )

  const showPastedImageNotice = (message: string) => {
    setPasteNotice(message)
    if (pasteNoticeTimerRef.current !== null) window.clearTimeout(pasteNoticeTimerRef.current)
    pasteNoticeTimerRef.current = window.setTimeout(() => setPasteNotice(null), 7000)
  }

  const showWebLmStudioNotice = useCallback((message: string) => {
    setWebLmStudioNotice(message)
    if (webLmStudioNoticeTimerRef.current !== null) {
      window.clearTimeout(webLmStudioNoticeTimerRef.current)
    }
    webLmStudioNoticeTimerRef.current = window.setTimeout(
      () => setWebLmStudioNotice(null),
      7000
    )
  }, [])

  const showSheetNotice = useCallback((message: string) => {
    setSheetNotice(message)
    if (sheetNoticeTimerRef.current !== null) window.clearTimeout(sheetNoticeTimerRef.current)
    sheetNoticeTimerRef.current = window.setTimeout(() => setSheetNotice(null), 7000)
  }, [])

  const readWebLmStudioHandoff = useCallback((sessionId: string): WebLmStudioHandoff => {
    const view = editorViewRef.current
    const current = useEditorStore.getState()
    const document = view ? view.state.doc.toString() : current.content
    const selection = view?.state.selection.main
    const selectionText =
      selection && !selection.empty ? document.slice(selection.from, selection.to) : ''
    const target = chooseWebLmStudioTarget(
      document,
      selectionText,
      selection?.from ?? 0,
      selection?.to ?? 0
    )
    return {
      version: 1,
      sessionId,
      docId: current.activeDocumentId,
      documentTitle: current.documentName,
      document,
      text: target.text,
      scope: target.scope,
      from: target.from,
      to: target.to,
      cursor: selection?.from ?? 0,
      createdAt: Date.now(),
    }
  }, [])

  const handleOpenWebLmStudio = useCallback(() => {
    const sessionId = createWebLmStudioSessionId()
    const handoff = readWebLmStudioHandoff(sessionId)
    if (!handoff.text.trim()) {
      showWebLmStudioNotice(t('webLmStudio.empty'))
      return
    }
    const url = buildWebLmStudioUrl(sessionId, { editorId: getWebLmStudioEditorId() })
    const opened = window.open(url, '_blank')
    if (!opened) {
      showWebLmStudioNotice(t('webLmStudio.blocked'))
      return
    }
    opened.opener = null
  }, [readWebLmStudioHandoff, showWebLmStudioNotice, t])

  // One channel per editor tab. Messages include the editor id that opened
  // web-lmstudio, so multiple editor tabs never overwrite each other's text.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const editorId = getWebLmStudioEditorId()
    const channel = new BroadcastChannel(WEB_LMSTUDIO_CHANNEL)

    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (!isWebLmStudioBridgeMessage(event.data)) return
      const message = event.data

      if (message.type === 'context.request') {
        if (message.editorId !== editorId) return
        const handoff = readWebLmStudioHandoff(message.sessionId)
        channel.postMessage({
          type: 'context.update',
          handoff,
        } satisfies WebLmStudioContextUpdate)
        return
      }

      if (message.type !== 'apply' || message.editorId !== editorId) return

      const current = useEditorStore.getState()
      const respond = (ok: boolean, reply: string) => {
        const result: WebLmStudioApplyResult = {
          type: 'apply.result',
          requestId: message.requestId,
          ok,
          message: reply,
        }
        channel.postMessage(result)
        showWebLmStudioNotice(reply)
      }

      if (message.docId !== current.activeDocumentId) {
        respond(false, t('webLmStudio.docSwitched'))
        return
      }
      const view = editorViewRef.current
      const document = view ? view.state.doc.toString() : current.content
      const replacement = message.text
      if (!replacement.trim()) {
        respond(false, t('webLmStudio.empty'))
        return
      }

      let change: { from: number; to: number; insert: string } | null = null
      let reply = ''

      if (message.mode === 'replace') {
        if (message.scope === 'document') {
          if (document !== message.expected) {
            respond(false, t('webLmStudio.documentChanged'))
            return
          }
          change = { from: 0, to: document.length, insert: replacement }
          reply = t('webLmStudio.appliedReplace')
        } else {
          const expected = message.expected
          const sameRange =
            message.from >= 0 &&
            message.to > message.from &&
            message.to <= document.length &&
            document.slice(message.from, message.to) === expected
          const firstMatch = expected ? document.indexOf(expected) : -1
          const uniqueMatch =
            firstMatch >= 0 && document.indexOf(expected, firstMatch + expected.length) === -1
          if (sameRange) {
            change = { from: message.from, to: message.to, insert: replacement }
            reply = t('webLmStudio.appliedReplace')
          } else if (uniqueMatch) {
            change = { from: firstMatch, to: firstMatch + expected.length, insert: replacement }
            reply = t('webLmStudio.appliedReplace')
          } else {
            const pos = view
              ? view.state.selection.main.from
              : Math.min(message.to, document.length)
            change = createInsertionChange(document, pos, replacement)
            reply = t('webLmStudio.appliedFallback')
          }
        }
      } else {
        const pos = view ? view.state.selection.main.to : document.length
        change = createInsertionChange(document, pos, replacement)
        reply = t('webLmStudio.appliedInsert')
      }

      if (!change) return
      if (view) {
        view.dispatch({
          changes: change,
          selection: { anchor: change.from + change.insert.length },
          scrollIntoView: true,
        })
      } else {
        current.setContent(
          `${document.slice(0, change.from)}${change.insert}${document.slice(change.to)}`
        )
      }
      respond(true, reply)
    }

    return () => channel.close()
  }, [readWebLmStudioHandoff, showWebLmStudioNotice, t])

  // 创建CodeMirror扩展配置
  const createExtensions = useCallback(() => {
    let stopLineDrag: (() => void) | null = null

    // Clicking a line number selects the whole line; dragging across line
    // numbers extends the selection over multiple lines, and Shift-click
    // extends it from the existing selection. The trailing line break is
    // deliberately excluded so the cursor stays on the selected line.
    const selectLinesFromGutter = (
      view: EditorView,
      block: { from: number },
      event: Event
    ) => {
      stopLineDrag?.()
      const mouse = event as MouseEvent
      const doc = view.state.doc
      const startLine = doc.lineAt(block.from)
      const baseFrom = view.state.selection.main.from
      const baseTo = view.state.selection.main.to

      const apply = (targetLine: { from: number; to: number }) => {
        let nextAnchor: number
        let head: number
        if (mouse.shiftKey) {
          if (targetLine.to < baseFrom) {
            nextAnchor = baseTo
            head = targetLine.from
          } else {
            nextAnchor = baseFrom
            head = Math.max(baseTo, targetLine.to)
          }
        } else if (targetLine.from < startLine.from) {
          nextAnchor = startLine.to
          head = targetLine.from
        } else {
          nextAnchor = startLine.from
          head = targetLine.to
        }
        const selection = view.state.selection.main
        if (selection.anchor === nextAnchor && selection.head === head) return
        view.dispatch({ selection: { anchor: nextAnchor, head }, scrollIntoView: true })
      }

      apply(startLine)
      view.focus()

      const onMouseMove = (moveEvent: MouseEvent) => {
        const pos = view.posAtCoords({ x: moveEvent.clientX, y: moveEvent.clientY })
        if (pos == null) return
        apply(doc.lineAt(pos))
      }
      const onMouseUp = () => stopLineDrag?.()

      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp, { once: true })
      stopLineDrag = () => {
        window.removeEventListener('mousemove', onMouseMove)
        window.removeEventListener('mouseup', onMouseUp)
        stopLineDrag = null
      }
    }

    return [
    // 基础设置
    lineNumbers({
      domEventHandlers: {
        mousedown(view, block, event) {
          selectLinesFromGutter(view, block, event)
          return true
        },
      },
    }),
    syntaxHighlighting(manuscriptStyle),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    
    // 自动换行
    EditorView.lineWrapping,
    
    // Markdown语言支持
    markdown(),
    
    // 键盘快捷键
    cmKeymap.of([
      { key: 'Mod-s', run: () => { flushWorkspaceSave(); return true } },
      indentWithTab,
      { key: 'Alt-l', mac: 'Ctrl-l', run: selectLineContent },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      ...lintKeymap,
    ]),
    
    // 内容更新监听
    EditorView.updateListener.of((update: { docChanged: boolean; state: EditorState }) => {
      if (update.docChanged) {
        setContent(update.state.doc.toString())
      }
    }),
    
    // 确保编辑器在DOM变化时正确渲染
    EditorView.domEventHandlers({
      paste: (event, view) => {
        const clipboard = (event as ClipboardEvent).clipboardData
        if (!clipboard) return false
        let html = ''
        let plainText = ''
        try {
          html = clipboard.getData('text/html')
          plainText = clipboard.getData('text/plain')
        } catch {
          // Some browsers restrict getData; fall through to image/plain paste.
        }
        const imageFiles = getClipboardImageFiles(clipboard)
        // A screenshot/copy-image usually has no plain text. Prefer embedding
        // it even if a browser also exposes an image-only HTML representation.
        if (imageFiles.length > 0 && plainText.trim().length === 0) {
          event.preventDefault()
          pastedImageHandlerRef.current?.(view, imageFiles)
          return true
        }
        if (shouldConvertClipboardHtml(html, plainText)) {
          // Copying from a web page, Google Docs, Word, or a spreadsheet
          // carries rich HTML. Convert it to Markdown instead of dropping the
          // formatting with a plain-text paste.
          event.preventDefault()
          pastedHtmlHandlerRef.current?.(view, html, plainText)
          return true
        }
        if (imageFiles.length === 0) return false
        // Mixed content without convertible HTML keeps the normal text paste.
        if (plainText.trim().length > 0) return false
        event.preventDefault()
        pastedImageHandlerRef.current?.(view, imageFiles)
        return true
      },
      scroll: (_event, view) => {
        const docId = editorDocIdRef.current
        if (docId) editorScrollCacheRef.current.set(docId, view.scrollDOM.scrollTop)
        if (editorViewRef.current) {
          editorViewRef.current.requestMeasure()
        }
        return false
      }
    }),
    ]
  }, [setContent])

  const saveEditorState = useCallback(() => {
    const view = editorViewRef.current
    const docId = editorDocIdRef.current
    if (!view || !docId) return
    editorStateCacheRef.current.set(docId, view.state)
    // After the editor DOM has been detached (e.g. when switching to preview)
    // reading scrollTop would give 0. The last scroll event already cached
    // the real position, so only refresh it while the view is connected.
    if (view.scrollDOM.isConnected) {
      editorScrollCacheRef.current.set(docId, view.scrollDOM.scrollTop)
    }
  }, [])

  // 清理编辑器
  const cleanupEditor = useCallback(() => {
    saveEditorState()
    if (editorViewRef.current) {
      editorViewRef.current.destroy()
      editorViewRef.current = null
    }
    setActiveEditorView(null)
    editorDocIdRef.current = null
  }, [saveEditorState])

  // 初始化（或重建）编辑器。每个文档保留自己的撤销历史和滚动位置，
  // 但不会把其他文档的历史或内容带过来。
  const initializeEditor = useCallback(() => {
    if (!editorRef.current) return

    // 先清理现有编辑器
    cleanupEditor()

    const docId = useEditorStore.getState().activeDocumentId
    const doc = useEditorStore.getState().content
    const cached = editorStateCacheRef.current.get(docId)
    const state =
      cached && cached.doc.toString() === doc
        ? cached
        : EditorState.create({
            // 从最新状态读取，避免切换/导入文档后拿到旧的 content
            doc,
            extensions: createExtensions()
          })

    const view = new EditorView({
      state,
      parent: editorRef.current
    })

    editorViewRef.current = view
    setActiveEditorView(view)
    editorDocIdRef.current = docId
    pendingToolbarPlaceholderRef.current = null
    const pendingDocumentChange = pendingDocumentChangeRef.current
    if (pendingDocumentChange) {
      pendingDocumentChangeRef.current = null
      // The pending change is applied to the freshly mounted editor below.
      // The content-sync effect for this same render still sees the previous
      // `content` value; without this guard it would immediately replace the
      // view with that stale value and undo the pending transaction.
      skipNextEditorSyncRef.current = true
      view.dispatch({
        changes: pendingDocumentChange,
        selection: { anchor: pendingDocumentChange.from + pendingDocumentChange.insert.length },
        scrollIntoView: true,
      })
    }
    const target = locateRef.current
    locateRef.current = null
    const scrollTop = editorScrollCacheRef.current.get(docId)

    // 确保编辑器正确渲染，并恢复该文档上次的滚动位置与焦点。
    requestAnimationFrame(() => {
      if (editorViewRef.current !== view) return
      view.requestMeasure()
      view.focus()
      if (target !== null) {
        const anchor = Math.max(0, Math.min(view.state.doc.length, target))
        view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) })
      } else if (scrollTop !== undefined) {
        // Focusing may scroll the cursor back into view, so restore the
        // saved scroll position afterwards (and once more after layout).
        view.scrollDOM.scrollTop = scrollTop
        requestAnimationFrame(() => {
          if (editorViewRef.current === view) view.scrollDOM.scrollTop = scrollTop
        })
      }
    })
  }, [createExtensions, cleanupEditor])

  // 进入编辑模式或切换当前文档时，重建编辑器
  useEffect(() => {
    if (viewMode !== 'editor') {
      cleanupEditor()
      return
    }
    initializeEditor()
    return cleanupEditor
  }, [viewMode, activeDocumentId, initializeEditor, cleanupEditor])

  // 更新内容 - 只在编辑器存在且内容不匹配时更新
  useEffect(() => {
    if (skipNextEditorSyncRef.current) {
      skipNextEditorSyncRef.current = false
      return
    }
    if (editorViewRef.current && viewMode === 'editor' && content !== editorViewRef.current.state.doc.toString()) {
      const transaction = editorViewRef.current.state.update({
        changes: {
          from: 0,
          to: editorViewRef.current.state.doc.length,
          insert: content
        }
      })
      editorViewRef.current.dispatch(transaction)
    }
  }, [content, viewMode])

  // 字号变化后让 CodeMirror 重新测量字体和行高。
  useEffect(() => {
    editorViewRef.current?.requestMeasure()
  }, [fontScale])

  // 处理窗口大小变化
  useEffect(() => {
    const handleResize = () => {
      if (editorViewRef.current) {
        editorViewRef.current.requestMeasure()
      }
    }

    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // 行内格式：选中文字时包住它；没有选区时插入占位文字并选中它。
  // 如果紧接着再点另一个行内按钮，而选区还是上一次刚插入的占位文字，
  // 就直接把上一次的语法整段换成新语法（后点的按钮生效），避免套娃。
  const wrapSelection = useCallback(
    (before: string, after: string, placeholder = '') => {
      const view = editorViewRef.current
      if (!view) return
      const state = view.state
      const selection = state.selection.main
      const pending = placeholder ? pendingToolbarPlaceholderRef.current : null
      const replacingPlaceholder =
        pending !== null &&
        selection.from === pending.placeholderFrom &&
        selection.to === pending.placeholderTo &&
        state.doc.sliceString(pending.start, pending.end) === pending.text

      const from = replacingPlaceholder ? pending.start : selection.from
      const to = replacingPlaceholder ? pending.end : selection.to
      const selectedText = replacingPlaceholder ? '' : state.doc.sliceString(selection.from, selection.to)
      const inner = selectedText || placeholder
      const inserted = before + inner + after
      const placeholderFrom = from + before.length
      const placeholderTo = placeholderFrom + inner.length

      view.dispatch({
        changes: { from, to, insert: inserted },
        selection: { anchor: placeholderFrom, head: placeholderTo },
        scrollIntoView: true,
      })

      pendingToolbarPlaceholderRef.current =
        !selectedText && placeholder !== ''
          ? {
              start: from,
              end: from + inserted.length,
              placeholderFrom,
              placeholderTo,
              text: inserted,
            }
          : null

      view.focus()
    },
    []
  )

  // 块级格式：改所选行的前缀（标题、引用、列表），而不是把语法当文字包起来。
  const editSelectedLines = useCallback((transform: (lines: string[]) => string[]) => {
    const view = editorViewRef.current
    if (!view) return
    const state = view.state
    const selection = state.selection.main
    const start = state.doc.lineAt(selection.from)
    let end = state.doc.lineAt(selection.to)
    if (selection.to === end.from && end.number > start.number) {
      end = state.doc.line(end.number - 1)
    }
    const lines: string[] = []
    for (let number = start.number; number <= end.number; number += 1) {
      lines.push(state.doc.line(number).text)
    }
    const next = transform(lines)
    if (next.every((line, index) => line === lines[index])) {
      view.focus()
      return
    }
    // Apply only the changed prefix/suffix of each line (usually just the
    // marker) instead of replacing the whole block. That keeps CodeMirror's
    // selection mapping sane after a heading/list/quote toggle.
    const changes: { from: number; to: number; insert: string }[] = []
    next.forEach((newText, index) => {
      const oldText = lines[index]
      if (newText === oldText) return
      let prefix = 0
      while (
        prefix < oldText.length &&
        prefix < newText.length &&
        oldText[prefix] === newText[prefix]
      ) {
        prefix += 1
      }
      let suffix = 0
      while (
        suffix < oldText.length - prefix &&
        suffix < newText.length - prefix &&
        oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
      ) {
        suffix += 1
      }
      const lineFrom = state.doc.line(start.number + index).from
      changes.push({
        from: lineFrom + prefix,
        to: lineFrom + oldText.length - suffix,
        insert: newText.slice(prefix, newText.length - suffix),
      })
    })
    // A pending inline placeholder stays valid across a line-prefix change;
    // map its ranges so another inline button can still replace it.
    const changeSet = state.changes(changes)
    const pending = pendingToolbarPlaceholderRef.current
    let mappedPending: PendingToolbarPlaceholder | null = null
    if (pending) {
      mappedPending = {
        start: changeSet.mapPos(pending.start, 1),
        end: changeSet.mapPos(pending.end, -1),
        placeholderFrom: changeSet.mapPos(pending.placeholderFrom, 1),
        placeholderTo: changeSet.mapPos(pending.placeholderTo, -1),
        text: pending.text,
      }
    }
    view.dispatch({ changes, scrollIntoView: true })
    if (mappedPending) {
      mappedPending.text = view.state.doc.sliceString(mappedPending.start, mappedPending.end)
    }
    pendingToolbarPlaceholderRef.current = mappedPending
    view.focus()
  }, [])

  const toolbarActions = {
    bold: () => wrapSelection('**', '**', 'text'),
    italic: () => wrapSelection('*', '*', 'text'),
    heading1: () => editSelectedLines((lines) => lines.map((line) => toggleHeading(line, 1))),
    heading2: () => editSelectedLines((lines) => lines.map((line) => toggleHeading(line, 2))),
    heading3: () => editSelectedLines((lines) => lines.map((line) => toggleHeading(line, 3))),
    quote: () => editSelectedLines((lines) => lines.map(toggleQuote)),
    code: () => wrapSelection('`', '`', 'code'),
    codeBlock: () => wrapSelection('```\n', '\n```', 'code'),
    link: () => wrapSelection('[', '](url)', 'text'),
    image: () => wrapSelection('![', '](url)', 'alt'),
    list: () => editSelectedLines((lines) => lines.map(toggleBullet)),
    orderedList: () => editSelectedLines(toggleOrderedList),
    horizontalRule: () => wrapSelection('\n---\n', ''),
    slideBreak: () => {
      const view = editorViewRef.current
      if (!view) return
      const line = view.state.doc.lineAt(view.state.selection.main.from)
      const prefix = line.from === 0 ? '' : '\n'
      const insertion = `${prefix}<!-- slide -->\n\n`
      view.dispatch({
        changes: { from: line.from, insert: insertion },
        selection: { anchor: line.from + insertion.length },
        scrollIntoView: true,
      })
      view.focus()
    },
  }

  // 工具栏组件
  const renderToolbar = () => (
    <div
      className="editor-scroll-x editor-toolbar bg-gray-50 border-b border-gray-200 p-2 flex items-center gap-1 overflow-x-auto lg:flex-wrap"
      onMouseDown={(event) => {
        // Keep the selection/focus in the editor when a toolbar button is
        // pressed; otherwise typing would stop until the user clicks back.
        if ((event.target as HTMLElement).closest('button')) event.preventDefault()
      }}
    >
      <div className="flex items-center gap-1">
        <button
          onClick={toolbarActions.heading1}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.heading1')}
          aria-label={t('editor.toolbar.heading1')}
        >
          <Heading1 size={16} />
        </button>
        <button
          onClick={toolbarActions.heading2}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.heading2')}
          aria-label={t('editor.toolbar.heading2')}
        >
          <Heading2 size={16} />
        </button>
        <button
          onClick={toolbarActions.heading3}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.heading3')}
          aria-label={t('editor.toolbar.heading3')}
        >
          <Heading3 size={16} />
        </button>
      </div>
      
      <div className="w-px h-8 bg-gray-300 mx-1" />
      
      <div className="flex items-center gap-1">
        <button
          onClick={toolbarActions.bold}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.bold')}
          aria-label={t('editor.toolbar.bold')}
        >
          <Bold size={16} />
        </button>
        <button
          onClick={toolbarActions.italic}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.italic')}
          aria-label={t('editor.toolbar.italic')}
        >
          <Italic size={16} />
        </button>
        <button
          onClick={toolbarActions.code}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.inlineCode')}
          aria-label={t('editor.toolbar.inlineCode')}
        >
          <Code size={16} />
        </button>
      </div>
      
      <div className="w-px h-8 bg-gray-300 mx-1" />
      
      <div className="flex items-center gap-1">
        <button
          onClick={toolbarActions.list}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.bulletList')}
          aria-label={t('editor.toolbar.bulletList')}
        >
          <List size={16} />
        </button>
        <button
          onClick={toolbarActions.orderedList}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.numberedList')}
          aria-label={t('editor.toolbar.numberedList')}
        >
          <ListOrdered size={16} />
        </button>
        <button
          onClick={toolbarActions.quote}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.quote')}
          aria-label={t('editor.toolbar.quote')}
        >
          <Quote size={16} />
        </button>
      </div>
      
      <div className="w-px h-8 bg-gray-300 mx-1" />
      
      <div className="flex items-center gap-1">
        <button
          onClick={toolbarActions.link}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.link')}
          aria-label={t('editor.toolbar.link')}
        >
          <Link size={16} />
        </button>
        <button
          onClick={toolbarActions.image}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.image')}
          aria-label={t('editor.toolbar.image')}
        >
          <Image size={16} />
        </button>
        <button
          onClick={toolbarActions.horizontalRule}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.horizontalRule')}
          aria-label={t('editor.toolbar.horizontalRule')}
        >
          <Minus size={16} />
        </button>
        <button
          type="button"
          onClick={toolbarActions.slideBreak}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title={t('editor.toolbar.slideBreak')}
          aria-label={t('editor.toolbar.slideBreak')}
          data-testid="editor-slide-break"
        >
          <SeparatorHorizontal size={16} />
        </button>
      </div>

      <div className="w-px h-8 bg-gray-300 mx-1" />

      <button
        type="button"
        onClick={() => setSheetPickerOpen(true)}
        className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
        title={t('sheets.insertTitle')}
        aria-label={t('sheets.insertTitle')}
        data-open-sheet-picker="true"
      >
        <Table2 size={16} />
      </button>

      <div className="w-px h-8 bg-gray-300 mx-1" />

      <div
        className="flex items-center gap-0.5 ml-auto"
        role="group"
        aria-label={t('editor.toolbar.fontSize')}
      >
        <button
          type="button"
          onClick={() => useFontScaleStore.getState().decrease()}
          disabled={fontScale <= FONT_SCALE_MIN + 0.001}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800 disabled:opacity-40 disabled:cursor-not-allowed font-semibold"
          title={t('editor.toolbar.fontSizeDecrease')}
          aria-label={t('editor.toolbar.fontSizeDecrease')}
        >
          A−
        </button>
        <button
          type="button"
          onClick={() => useFontScaleStore.getState().reset()}
          className="min-w-[3.25rem] px-2 py-2 rounded text-xs text-gray-600 hover:bg-gray-200 tabular-nums"
          title={t('editor.toolbar.fontSizeReset')}
          aria-label={t('editor.toolbar.fontSizeReset')}
          aria-live="polite"
        >
          {Math.round(fontScale * 100)}%
        </button>
        <button
          type="button"
          onClick={() => useFontScaleStore.getState().increase()}
          disabled={fontScale >= FONT_SCALE_MAX - 0.001}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800 disabled:opacity-40 disabled:cursor-not-allowed font-semibold"
          title={t('editor.toolbar.fontSizeIncrease')}
          aria-label={t('editor.toolbar.fontSizeIncrease')}
        >
          A+
        </button>
      </div>
    </div>
  )


  const openTable = async () => {
    const view = editorViewRef.current
    if (!view) return
    const offset = view.state.selection.main.head
    const source = view.state.doc
    try {
      const { createTableSession } = await import('../utils/gfmTables')
      if (view !== editorViewRef.current || source !== view.state.doc) return
      setGfmEditTable(createTableSession(source.toString(), offset))
    } catch {
      showSheetNotice(t('sheets.loadUnavailable'))
    }
  }

  const renderEditorContent = () => (
    <div className={`manuscript ${formatOpen ? 'with-tools' : ''}`}>
      <div className="manuscript-meta">
        <input
          value={documentName}
          onChange={e => useEditorStore.getState().setDocumentName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') editorViewRef.current?.focus() }}
          aria-label={t('editor.documentName')}
          placeholder={t('editor.documentName')}
        />
        {created && Number.isFinite(created.getTime()) && <time dateTime={created.toISOString()}>
          / {created.toLocaleDateString('sv-SE').replace(/-/g, ' . ')}
        </time>}
      </div>
      <div className="flex-1 relative min-h-0">
        <div ref={editorRef} className="w-full h-full editor-codemirror" />
        {!content.trim() && <FileUploader />}
      </div>
      <div hidden={!formatOpen} id="format-tools">{renderToolbar()}</div>
      <div className="manuscript-actions">
        <span className="manuscript-count">{t('editor.characters', { count: content.replace(/\s/g, '').length })}</span>
        <button onMouseDown={event => event.preventDefault()} onClick={() => setFormatOpen(!formatOpen)} aria-expanded={formatOpen}
          aria-controls="format-tools" aria-label={t('editor.format')} title={t('editor.format')}>
          <Type size={17} />
        </button>
        <button onClick={handleOpenWebLmStudio} title={t('webLmStudio.linkTitle')} aria-label={t('webLmStudio.link')}>
          <Sparkles size={17} />
        </button>
        <button className="manuscript-fullscreen" onClick={() => setIsFullscreen(!isFullscreen)} aria-pressed={isFullscreen}
          title={isFullscreen ? t('editor.exitFullscreen') : t('editor.fullscreen')}
          aria-label={isFullscreen ? t('editor.exitFullscreen') : t('editor.fullscreen')}>
          {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
        <div className="flex-1" />
        <button title={t('drawing.open')} onClick={() => setDrawingSession({ mode: 'new', label: createDrawingLabel() })}
          onPointerEnter={() => prefetchView(loadDrawingModal)} onFocus={() => prefetchView(loadDrawingModal)}>
          <PencilRuler size={17} />{t('drawing.open')}
        </button>
        <button data-testid="open-markdown-table" onClick={() => void openTable()} title={t('sheets.gfmEditTitle')}>
          <Grid size={17} />{t('editor.table')}
        </button>
      </div>
    </div>
  )

  const insertDrawing = useCallback(
    ({ dataUrl, alt }: { dataUrl: string; alt: string }) => {
      if (!drawingSession) return false
      const label = drawingSession.label
      if (drawingSession.mode === 'edit') {
        const updated = replaceDrawingReferenceData(
          useEditorStore.getState().content,
          label,
          dataUrl
        )
        if (updated === null) return false
        setContent(updated)
        setDrawingSession(null)
        return true
      }

      const safeAlt = alt.replace(/([\\[\]])/g, '\\$1')
      const marker = `![${safeAlt}][${label}]`
      const view = editorViewRef.current

      if (view && viewMode === 'editor') {
        const { from } = view.state.selection.main
        const doc = view.state.doc
        const before = doc.sliceString(Math.max(0, from - 1), from)
        const after = doc.sliceString(from, Math.min(doc.length, from + 1))
        const prefix = from > 0 && before !== '\n' ? '\n\n' : ''
        const suffix = after && after !== '\n' ? '\n\n' : '\n'
        const insertion = `${prefix}${marker}${suffix}`
        // Put the huge data URL at the end of the document as a Markdown
        // reference definition, so the prose around the cursor stays readable.
        const tail = doc.sliceString(Math.max(0, doc.length - 2))
        const definitionPrefix =
          doc.length === 0
            ? '\n'
            : tail.endsWith('\n\n')
              ? ''
              : tail.endsWith('\n')
                ? '\n'
                : '\n\n'
        const definition = `${definitionPrefix}[${label}]: ${dataUrl}\n`
        view.dispatch({
          changes: [
            { from, insert: insertion },
            { from: doc.length, insert: definition },
          ],
          selection: { anchor: from + insertion.length },
          scrollIntoView: true,
        })
        view.focus()
      } else {
        const current = useEditorStore.getState().content
        const prefix =
          current.length === 0 || current.endsWith('\n\n')
            ? ''
            : current.endsWith('\n')
              ? '\n'
              : '\n\n'
        setContent(`${current}${prefix}${marker}\n\n[${label}]: ${dataUrl}\n`)
      }
      setDrawingSession(null)
      return true
    },
    [viewMode, setContent, drawingSession]
  )

  const openDrawingEditor = useCallback((label: string) => {
    setDrawingSession({ mode: 'edit', label })
  }, [])

  const openSheetPage = useCallback((sheetId: string) => {
    const url = `/sheets/${encodeURIComponent(sheetId)}`
    const opened = window.open(url, '_blank')
    if (opened) opened.opener = null
    else window.location.assign(url)
  }, [])

  const openGfmTableEditor = useCallback((table: GfmTable) => {
    const current = useEditorStore.getState().content
    setGfmEditTable({ ...table, source: current.slice(table.start, table.end) })
  }, [])

  const handleGfmTableSave = useCallback(
    async (rows: string[][], alignments: GfmTableAlignment[]) => {
      const session = gfmEditTable
      if (!session) return
      setGfmEditTable(null)
      const current = useEditorStore.getState().content
      if (current.slice(session.start, session.end) !== session.source) {
        showSheetNotice(t('sheets.tableChanged'))
        return
      }
      const { replaceGfmTable } = await import('../utils/gfmTables')
      const latest = useEditorStore.getState()
      if (latest.activeDocumentId !== activeDocumentId || latest.content !== current) {
        showSheetNotice(t('sheets.tableChanged'))
        return
      }
      const next = replaceGfmTable(current, session, rows, alignments)
      if (next === null) {
        showSheetNotice(t('sheets.tableChanged'))
        return
      }
      if (next === current) return
      const replacement = next.slice(
        session.start,
        next.length - (current.length - session.end)
      )
      const change: PendingDocumentChange = {
        from: session.start,
        to: session.end,
        insert: replacement,
      }
      const view = editorViewRef.current
      if (view && viewMode === 'editor') {
        view.dispatch({
          changes: change,
          selection: { anchor: change.from + change.insert.length },
          scrollIntoView: true,
        })
        view.focus()
      } else {
        pendingDocumentChangeRef.current = change
        setViewMode('editor')
      }
    },
    [activeDocumentId, gfmEditTable, showSheetNotice, t, viewMode]
  )

  const handleInsertSheet = useCallback(
    async (sheetId: string) => {
      setSheetPickerOpen(false)
      const doc = useSheetStore.getState().docs[sheetId]
      if (!doc) return
      const { createSheetBlock } = await import('../utils/sheetBlocks')
      const block = createSheetBlock(sheetId, {
        rows: doc.preview.rows,
        alignments: doc.preview.alignments,
      })
      const view = editorViewRef.current
      if (view) {
        const document = view.state.doc.toString()
        const pos = view.state.selection.main.to
        const change = createInsertionChange(document, pos, block)
        view.dispatch({
          changes: change,
          selection: { anchor: change.from + change.insert.length },
          scrollIntoView: true,
        })
        view.focus()
      } else {
        const current = useEditorStore.getState().content
        const change = createInsertionChange(current, current.length, block)
        useEditorStore
          .getState()
          .setContent(current.slice(0, change.from) + change.insert + current.slice(change.to))
      }
      showSheetNotice(t('sheets.inserted'))
    },
    [showSheetNotice, t]
  )

  const handlePastedImages = async (view: EditorView, files: File[]) => {
    if (files.some((file) => file.size > MAX_PASTED_IMAGE_BYTES)) {
      showPastedImageNotice(t('editor.pasteImageTooLarge'))
      return
    }
    try {
      const images = await Promise.all(
        files.map(async (file) => {
          const dataUrl = await readImageFileAsDataUrl(file)
          const name = file.name.replace(/\.[^.]+$/, '').trim()
          return {
            label: createPastedImageLabel(),
            alt: name || t('editor.toolbar.image'),
            dataUrl,
          }
        })
      )
      if (!view.dom.isConnected) return
      const selection = view.state.selection.main
      const { changes, cursor } = buildImageReferenceInsertion(
        view.state.doc.toString(),
        selection.from,
        selection.to,
        images
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        scrollIntoView: true,
      })
      view.focus()
    } catch (error) {
      console.error('Pasting image failed:', error)
      showPastedImageNotice(t('editor.pasteImageFailed'))
    }
  }

  pastedImageHandlerRef.current = (view, files) => {
    void handlePastedImages(view, files)
  }

  const handlePastedHtml = async (view: EditorView, html: string, plainText: string) => {
    let markdown = plainText
    try {
      const { convertClipboardHtmlToMarkdown } = await import('../utils/clipboardHtmlToMarkdown')
      const converted = convertClipboardHtmlToMarkdown(html)
      if (converted.trim()) markdown = converted
    } catch (error) {
      console.error('Converting pasted HTML failed:', error)
    }
    if (!view.dom.isConnected || !markdown) return
    view.dispatch({ ...view.state.replaceSelection(markdown), scrollIntoView: true })
    view.focus()
  }

  pastedHtmlHandlerRef.current = (view, html, plainText) => {
    void handlePastedHtml(view, html, plainText)
  }

  const handleEditorDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    if (
      !(
        file.type === 'text/markdown' ||
        file.type === 'text/plain' ||
        /\.(md|markdown|txt)$/i.test(file.name)
      )
    ) {
      return
    }
    const reader = new FileReader()
    reader.onload = (event) => {
      const text = String(event.target?.result ?? '')
      addDocument({
        title: file.name.replace(/\.[^/.]+$/, '') || DEFAULT_DOCUMENT_TITLE,
        content: text,
      })
    }
    reader.readAsText(file)
  }

  return (
    <div
      data-fullscreen-writing={isFullscreen && viewMode === 'editor' ? true : undefined}
      className={`flex-1 flex flex-col h-full ${isFullscreen ? 'fixed inset-0 z-50 bg-white' : ''}`}>
      <h1 className="sr-only">{t('meta.title')}</h1>

      <EditorHeader sidebarOpen={sidebarOpen} onOpenSidebar={onOpenSidebar}
        views={<>
          <button onClick={() => setViewMode('editor')} aria-pressed={viewMode === 'editor'}>
            <PenLine size={17} />{t('editor.editor')}
          </button>
          <button onClick={() => setViewMode('mindmap')} aria-pressed={viewMode === 'mindmap'}
            onPointerEnter={() => prefetchView(loadMindMapView)} onFocus={() => prefetchView(loadMindMapView)}
            title={t('mindmap.hint')}>
            <Network size={17} />{t('mindmap.title')}
          </button>
          <button onClick={openSlides} aria-pressed={viewMode === 'slides'}
            onPointerEnter={() => prefetchView(loadSlidesView)} onFocus={() => prefetchView(loadSlidesView)}
            title={t('slides.hint')}>
            <Presentation size={17} />{t('slides.title')}
          </button>
          <button onClick={() => setViewMode('preview')} aria-pressed={isPreview}
            onPointerEnter={() => prefetchView(loadMarkdownPreview)} onFocus={() => prefetchView(loadMarkdownPreview)}>
            <BookOpen size={17} />{t('editor.preview')}
          </button>
        </>}
      />

      {/* Main Content */}
      <div
        ref={workspaceRef}
        className={`shanye-workspace overflow-hidden min-h-0 ${
          viewMode === 'slides' ? 'fixed inset-0 z-[80]' : 'relative flex-1 editor-container'
        }`}
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        onDrop={handleEditorDrop}
      >
        {viewMode === 'slides' ? (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center">
                <div
                  className="h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent"
                  role="status"
                  aria-label="Loading"
                />
              </div>
            }
          >
            <SlidesView
              workspaceRef={workspaceRef}
              content={content}
              documentName={documentName}
              onExit={() => setViewMode('editor')}
            />
          </Suspense>
        ) : viewMode === 'mindmap' ? (
          <div className="h-full">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center">
                  <div
                    className="h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent"
                    role="status"
                    aria-label="Loading"
                  />
                </div>
              }
            >
              <MindMapView content={content} documentName={documentName} onChange={setContent}
                documentId={activeDocumentId} snapshots={mindMapSnapshots}
                onLocate={offset => { locateRef.current = offset; setViewMode('editor') }} />
            </Suspense>
          </div>
        ) : isPreview ? (
          <div className="editor-content h-full overflow-auto">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center">
                  <div
                    className="h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent"
                    role="status"
                    aria-label="Loading"
                  />
                </div>
              }
            >
              <MarkdownPreview
                content={content}
                onEditDrawing={openDrawingEditor}
                onEditTable={openGfmTableEditor}
                onOpenSheet={openSheetPage}
              />
            </Suspense>
          </div>
        ) : (
          renderEditorContent()
        )}
      </div>

      {pasteNotice && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-[70] max-w-sm rounded-md bg-gray-800 px-3 py-2 text-sm text-white shadow-lg"
        >
          {pasteNotice}
        </div>
      )}

      {webLmStudioNotice && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-[71] max-w-sm rounded-md bg-gray-800 px-3 py-2 text-sm text-white shadow-lg"
        >
          {webLmStudioNotice}
        </div>
      )}

      {sheetNotice && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-[72] max-w-sm rounded-md bg-gray-800 px-3 py-2 text-sm text-white shadow-lg"
        >
          {sheetNotice}
        </div>
      )}

      {gfmEditTable && (
        <LazyLoadBoundary
          resetKey={`${activeDocumentId}:${gfmEditTable.start}`}
          fallback={
            <div
              role="alert"
              className="fixed inset-0 z-[110] flex flex-col items-center justify-center gap-3 bg-white p-6 text-center"
            >
              <p className="max-w-md text-sm text-gray-700">{t('sheets.loadUnavailable')}</p>
              <button
                type="button"
                onClick={() => setGfmEditTable(null)}
                className="rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-100"
              >
                {t('common.close')}
              </button>
            </div>
          }
        >
          <Suspense
            fallback={
              <div
                className="fixed inset-0 z-[110] flex items-center justify-center bg-white"
                role="status"
                aria-label={t('sheets.gfmEditTitle')}
              >
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
              </div>
            }
          >
            <GfmTableEditorModal
              table={gfmEditTable}
              onCancel={() => setGfmEditTable(null)}
              onSave={(rows, alignments) => void handleGfmTableSave(rows, alignments)}
            />
          </Suspense>
        </LazyLoadBoundary>
      )}

      {sheetPickerOpen && (
        <SheetPickerModal
          onClose={() => setSheetPickerOpen(false)}
          onInsert={(sheetId) => void handleInsertSheet(sheetId)}
        />
      )}

      {drawingSession && (
        <Suspense
          fallback={
            <div
              className="fixed inset-0 z-[100] flex items-center justify-center bg-white"
              role="status"
              aria-label={t('drawing.title')}
            >
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
            </div>
          }
        >
          <DrawingModal
            documentId={activeDocumentId}
            drawingId={drawingSession.label}
            editing={drawingSession.mode === 'edit'}
            onInsert={insertDrawing}
            onClose={() => setDrawingSession(null)}
          />
        </Suspense>
      )}
    </div>
  )
}

export default Editor 
