import { useState, useEffect, useRef, useCallback } from 'react'
import { useEditorStore } from '../stores/editorStore'
import MarkdownPreview from './MarkdownPreview'
import FileUploader from './FileUploader'
import EditorHeader from './EditorHeader'
import { EditorView } from '@codemirror/view'
import { EditorState } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { foldGutter, indentOnInput, bracketMatching, foldKeymap } from '@codemirror/language'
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
  Type
} from 'lucide-react'

const Editor = () => {
  const { content, setContent, setDocumentName } = useEditorStore()
  const [isPreview, setIsPreview] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [editorKey, setEditorKey] = useState(0) // 用于强制重新渲染编辑器
  const editorRef = useRef<HTMLDivElement>(null)
  const editorViewRef = useRef<EditorView | null>(null)

  // 创建CodeMirror扩展配置
  const createExtensions = useCallback(() => [
    // 基础设置
    lineNumbers(),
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
      scroll: () => {
        if (editorViewRef.current) {
          editorViewRef.current.requestMeasure()
        }
        return false
      }
    }),
    
    // 主题样式
    EditorView.theme({
      "&": {
        fontSize: "14px",
        fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', 'Monaco', monospace",
        height: "100%",
      },
      ".cm-content": {
        padding: "16px",
        height: "100%",
      },
      ".cm-focused": {
        outline: "none",
      },
      ".cm-editor": {
        height: "100%",
      },
      ".cm-scroller": {
        fontFamily: "inherit",
        height: "100%",
      },
      ".cm-line": {
        lineHeight: "1.6",
      },
      ".cm-selectionBackground": {
        backgroundColor: "#b3d4fc !important",
      },
      ".cm-cursor": {
        borderLeft: "2px solid #007acc",
      },
      ".cm-focused .cm-cursor": {
        borderLeft: "2px solid #007acc",
      },
      ".cm-focused .cm-selectionBackground": {
        backgroundColor: "#b3d4fc",
      },
    }),
  ], [setContent])

  // 清理编辑器
  const cleanupEditor = useCallback(() => {
    if (editorViewRef.current) {
      editorViewRef.current.destroy()
      editorViewRef.current = null
    }
  }, [])

  // 初始化编辑器
  const initializeEditor = useCallback(() => {
    if (!editorRef.current) return

    // 先清理现有编辑器
    cleanupEditor()

    const state = EditorState.create({
      doc: content,
      extensions: createExtensions()
    })
    
    const view = new EditorView({
      state,
      parent: editorRef.current
    })
    
    editorViewRef.current = view
    
    // 确保编辑器正确渲染
    setTimeout(() => {
      if (editorViewRef.current) {
        editorViewRef.current.requestMeasure()
      }
    }, 0)
  }, [createExtensions, cleanupEditor]) // 移除content依赖

  // 当切换到编辑模式时，确保编辑器存在
  useEffect(() => {
    if (!isPreview) {
      if (!editorViewRef.current) {
        // 只有在编辑器不存在时才创建
        setEditorKey(prev => prev + 1)
        setTimeout(() => {
          initializeEditor()
        }, 100)
      }
    } else {
      // 预览模式时清理编辑器
      cleanupEditor()
    }
  }, [isPreview, initializeEditor, cleanupEditor])

  // 组件挂载时初始化编辑器
  useEffect(() => {
    if (!isPreview) {
      initializeEditor()
    }
  }, []) // 只在挂载时执行一次

  // 组件卸载时清理
  useEffect(() => {
    return () => {
      cleanupEditor()
    }
  }, [cleanupEditor])

  // 更新内容 - 只在编辑器存在且内容不匹配时更新
  useEffect(() => {
    if (editorViewRef.current && !isPreview && content !== editorViewRef.current.state.doc.toString()) {
      const transaction = editorViewRef.current.state.update({
        changes: {
          from: 0,
          to: editorViewRef.current.state.doc.length,
          insert: content
        }
      })
      editorViewRef.current.dispatch(transaction)
    }
  }, [content, isPreview])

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

  // 工具栏功能函数
  const insertText = useCallback((before: string, after: string = '') => {
    if (!editorViewRef.current) return
    
    const { state, dispatch } = editorViewRef.current
    const { from, to } = state.selection.main
    
    const selectedText = state.doc.sliceString(from, to)
    const newText = before + selectedText + after
    
    dispatch({
      changes: { from, to, insert: newText },
      selection: { anchor: from + before.length, head: from + before.length + selectedText.length }
    })
  }, [])


  const toolbarActions = {
    bold: () => insertText('**', '**'),
    italic: () => insertText('*', '*'),
    heading1: () => insertText('# '),
    heading2: () => insertText('## '),
    heading3: () => insertText('### '),
    quote: () => insertText('> '),
    code: () => insertText('`', '`'),
    codeBlock: () => insertText('```\n', '\n```'),
    link: () => insertText('[', '](url)'),
    image: () => insertText('![', '](url)'),
    list: () => insertText('- '),
    orderedList: () => insertText('1. '),
    horizontalRule: () => insertText('\n---\n'),
  }

  // 工具栏组件
  const Toolbar = () => (
    <div className="bg-gray-50 border-b border-gray-200 p-2 flex flex-wrap gap-1">
      <div className="flex items-center gap-1">
        <button
          onClick={toolbarActions.heading1}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="标题 1"
        >
          <Heading1 size={16} />
        </button>
        <button
          onClick={toolbarActions.heading2}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="标题 2"
        >
          <Heading2 size={16} />
        </button>
        <button
          onClick={toolbarActions.heading3}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="标题 3"
        >
          <Heading3 size={16} />
        </button>
      </div>
      
      <div className="w-px h-8 bg-gray-300 mx-1" />
      
      <div className="flex items-center gap-1">
        <button
          onClick={toolbarActions.bold}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="粗体"
        >
          <Bold size={16} />
        </button>
        <button
          onClick={toolbarActions.italic}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="斜体"
        >
          <Italic size={16} />
        </button>
        <button
          onClick={toolbarActions.code}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="行内代码"
        >
          <Code size={16} />
        </button>
      </div>
      
      <div className="w-px h-8 bg-gray-300 mx-1" />
      
      <div className="flex items-center gap-1">
        <button
          onClick={toolbarActions.list}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="无序列表"
        >
          <List size={16} />
        </button>
        <button
          onClick={toolbarActions.orderedList}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="有序列表"
        >
          <ListOrdered size={16} />
        </button>
        <button
          onClick={toolbarActions.quote}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="引用"
        >
          <Quote size={16} />
        </button>
      </div>
      
      <div className="w-px h-8 bg-gray-300 mx-1" />
      
      <div className="flex items-center gap-1">
        <button
          onClick={toolbarActions.link}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="链接"
        >
          <Link size={16} />
        </button>
        <button
          onClick={toolbarActions.image}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="图片"
        >
          <Image size={16} />
        </button>
        <button
          onClick={toolbarActions.horizontalRule}
          className="p-2 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-800"
          title="分割线"
        >
          <Minus size={16} />
        </button>
      </div>
    </div>
  )


  const renderEditorContent = () => {
    return (
      <div className="h-full flex flex-col">
        {/* 工具栏 */}
        <Toolbar />
        
        {/* 编辑器 */}
        <div className="flex-1 relative min-h-0">
          <div 
            key={`editor-${editorKey}`}
            ref={editorRef}
            className="w-full h-full editor-codemirror"
          />
        </div>
      </div>
    )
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
      setContent(text)
      setDocumentName(file.name.replace(/\.[^/.]+$/, '') || 'Untitled')
    }
    reader.readAsText(file)
  }

  return (
    <div className={`flex-1 flex flex-col h-full ${isFullscreen ? 'fixed inset-0 z-50 bg-white' : ''}`}>
      {/* Header */}
      <EditorHeader />

      {/* Editor/Preview Toggle */}
      <div className="bg-white border-b border-gray-200 p-2 flex-shrink-0">
        <div className="flex gap-2 items-center">
          <button
            onClick={() => setIsPreview(false)}
            className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
              !isPreview 
                ? 'bg-blue-500 text-white shadow-sm' 
                : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
            }`}
          >
            <Type size={14} className="inline mr-1" />
            编辑器
          </button>
          <button
            onClick={() => setIsPreview(true)}
            className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
              isPreview 
                ? 'bg-blue-500 text-white shadow-sm' 
                : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
            }`}
          >
            <Type size={14} className="inline mr-1" />
            预览
          </button>
          
          <div className="flex-1" />
          
          <button
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="px-3 py-1 rounded text-sm bg-gray-200 text-gray-700 hover:bg-gray-300 transition-colors"
            title={isFullscreen ? "退出全屏" : "全屏"}
          >
            {isFullscreen ? "退出全屏" : "全屏"}
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div
        className="flex-1 bg-white editor-container overflow-hidden min-h-0 relative"
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        onDrop={handleEditorDrop}
      >
        {isPreview ? (
          <div className="editor-content h-full overflow-auto">
            <MarkdownPreview content={content} />
          </div>
        ) : (
          renderEditorContent()
        )}
        {content.trim().length === 0 && <FileUploader />}
      </div>
    </div>
  )
}

export default Editor 