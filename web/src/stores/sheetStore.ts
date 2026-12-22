import { create } from 'zustand'
import {
  deleteStoredSheet,
  getStoredSheet,
  isSheetStorageAvailable,
  listStoredSheets,
  putStoredSheet,
  putStoredSheetIfRevision,
  SheetRevisionConflictError,
} from '../services/sheetRepository'
import {
  createSheetDocument,
  type SheetDocument,
  type SheetPreview,
} from '../utils/sheetModel'
import type { IWorkbookData } from '@univerjs/core'

export const SHEET_SYNC_CHANNEL = 'mdp-sheets-v1'

type SheetSyncMessage =
  | { type: 'sheet.updated'; id: string; revision: number }
  | { type: 'sheet.deleted'; id: string }

interface SheetStoreState {
  docs: Record<string, SheetDocument>
  loaded: boolean
  loading: boolean
  loadError: string | null

  createSheet: (options?: {
    title?: string
    snapshot?: IWorkbookData
    preview?: SheetPreview
  }) => Promise<SheetDocument>
  saveSheet: (
    id: string,
    snapshot: IWorkbookData,
    preview: SheetPreview,
    expectedRevision: number
  ) => Promise<SheetDocument>
  renameSheet: (id: string, title: string) => Promise<SheetDocument>
  deleteSheet: (id: string) => Promise<void>
  refreshSheet: (id: string) => Promise<SheetDocument | null>
}

let channel: BroadcastChannel | null = null
let channelInitialized = false
let initializePromise: Promise<void> | null = null

const postSheetMessage = (message: SheetSyncMessage) => {
  channel?.postMessage(message)
}

const applyRemoteSheet = async (id: string) => {
  const doc = await getStoredSheet(id)
  if (!doc) return
  useSheetStore.setState((state) => {
    const current = state.docs[id]
    if (current && current.revision >= doc.revision) return state
    return { docs: { ...state.docs, [id]: doc } }
  })
}

const initSheetChannel = () => {
  if (channelInitialized) return
  channelInitialized = true
  if (typeof BroadcastChannel === 'undefined') return
  channel = new BroadcastChannel(SHEET_SYNC_CHANNEL)
  channel.onmessage = (event: MessageEvent<unknown>) => {
    const data = event.data as SheetSyncMessage | null
    if (!data || typeof data !== 'object' || typeof data.id !== 'string') return
    if (data.type === 'sheet.updated') {
      void applyRemoteSheet(data.id).catch((error) => {
        console.error('Failed to read an updated sheet:', error)
      })
    } else if (data.type === 'sheet.deleted') {
      useSheetStore.setState((state) => {
        if (!(data.id in state.docs)) return state
        const docs = { ...state.docs }
        delete docs[data.id]
        return { docs }
      })
    }
  }
}

/** Load all local sheets once and start listening for changes from other tabs. */
export const initializeSheetStore = (): Promise<void> => {
  initSheetChannel()
  if (initializePromise) return initializePromise
  initializePromise = (async () => {
    useSheetStore.setState({ loading: true })
    try {
      if (!isSheetStorageAvailable()) {
        useSheetStore.setState({
          loaded: true,
          loading: false,
          loadError: 'unavailable',
        })
        return
      }
      const docs = await listStoredSheets()
      useSheetStore.setState({
        docs: Object.fromEntries(docs.map((doc) => [doc.id, doc])),
        loaded: true,
        loading: false,
        loadError: null,
      })
    } catch (error) {
      console.error('Failed to load local sheets:', error)
      useSheetStore.setState({
        loaded: true,
        loading: false,
        loadError: 'load-failed',
      })
    }
  })()
  return initializePromise
}

export const useSheetStore = create<SheetStoreState>((set, get) => ({
  docs: {},
  loaded: false,
  loading: false,
  loadError: null,

  createSheet: async (options = {}) => {
    await initializeSheetStore()
    const doc = createSheetDocument(options)
    await putStoredSheet(doc)
    set((state) => ({ docs: { ...state.docs, [doc.id]: doc } }))
    postSheetMessage({ type: 'sheet.updated', id: doc.id, revision: doc.revision })
    return doc
  },

  saveSheet: async (id, snapshot, preview, expectedRevision) => {
    const current = get().docs[id]
    if (!current) throw new Error('Sheet not found')
    const next: SheetDocument = {
      ...current,
      snapshot,
      preview,
      revision: expectedRevision + 1,
      updatedAt: Date.now(),
    }
    await putStoredSheetIfRevision(next, expectedRevision)
    set((state) => ({ docs: { ...state.docs, [id]: next } }))
    postSheetMessage({ type: 'sheet.updated', id, revision: next.revision })
    return next
  },

  renameSheet: async (id, title) => {
    const current = get().docs[id]
    if (!current) throw new Error('Sheet not found')
    const trimmed = title.trim()
    if (!trimmed || trimmed === current.title) return current
    const next: SheetDocument = {
      ...current,
      title: trimmed,
      revision: current.revision + 1,
      updatedAt: Date.now(),
    }
    await putStoredSheetIfRevision(next, current.revision)
    set((state) => ({ docs: { ...state.docs, [id]: next } }))
    postSheetMessage({ type: 'sheet.updated', id, revision: next.revision })
    return next
  },

  deleteSheet: async (id) => {
    await deleteStoredSheet(id)
    set((state) => {
      if (!(id in state.docs)) return state
      const docs = { ...state.docs }
      delete docs[id]
      return { docs }
    })
    postSheetMessage({ type: 'sheet.deleted', id })
  },

  refreshSheet: async (id) => {
    const doc = await getStoredSheet(id)
    if (!doc) {
      set((state) => {
        if (!(id in state.docs)) return state
        const docs = { ...state.docs }
        delete docs[id]
        return { docs }
      })
      return null
    }
    set((state) => ({ docs: { ...state.docs, [id]: doc } }))
    return doc
  },
}))

export { SheetRevisionConflictError }
