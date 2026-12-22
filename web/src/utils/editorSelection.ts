import type { EditorView } from '@codemirror/view'

let activeView: EditorView | null = null

/** The editor registers its current CodeMirror view so sidebar actions can read its selection. */
export const setActiveEditorView = (view: EditorView | null) => {
  activeView = view
}

/**
 * Text currently selected in the Markdown editor, if any. The sidebar's
 * DeepSeek link uses this to send a passage instead of the whole document.
 */
export const getActiveEditorSelection = (): string => {
  if (!activeView) return ''
  const selection = activeView.state.selection.main
  if (selection.empty) return ''
  return activeView.state.sliceDoc(selection.from, selection.to)
}
