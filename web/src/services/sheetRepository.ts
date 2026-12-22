import { normalizeSheetDocument, type SheetDocument } from '../utils/sheetModel'

const DB_NAME = 'mdp_sheets_v1'
const STORE_NAME = 'sheets'
const DB_VERSION = 1

export class SheetRevisionConflictError extends Error {
  currentRevision: number
  constructor(currentRevision: number) {
    super('Sheet was modified in another tab')
    this.name = 'SheetRevisionConflictError'
    this.currentRevision = currentRevision
  }
}

let dbPromise: Promise<IDBDatabase> | null = null

const openDatabase = (): Promise<IDBDatabase> => {
  if (dbPromise) return dbPromise
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available'))
  }
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
    }
    request.onerror = () => {
      dbPromise = null
      reject(request.error ?? new Error('Could not open sheet storage'))
    }
    request.onblocked = () => {
      reject(new Error('Sheet storage is blocked by another tab'))
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }
  })
  return dbPromise
}

const requestToPromise = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Sheet storage request failed'))
  })

export const isSheetStorageAvailable = (): boolean => typeof indexedDB !== 'undefined'

export const listStoredSheets = async (): Promise<SheetDocument[]> => {
  const db = await openDatabase()
  const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll()
  const raw = await requestToPromise<unknown[]>(request)
  const docs: SheetDocument[] = []
  for (const item of raw) {
    const doc = normalizeSheetDocument(item)
    if (doc) docs.push(doc)
  }
  return docs
}

export const getStoredSheet = async (id: string): Promise<SheetDocument | null> => {
  const db = await openDatabase()
  const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id)
  const raw = await requestToPromise<unknown>(request)
  return normalizeSheetDocument(raw)
}

export const putStoredSheet = async (doc: SheetDocument): Promise<void> => {
  const db = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Could not save sheet'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not save sheet'))
    tx.objectStore(STORE_NAME).put(doc)
  })
}

/**
 * Compare-and-set write. The check and write share one IndexedDB transaction,
 * so two tabs cannot both save on top of the same revision.
 */
export const putStoredSheetIfRevision = async (
  next: SheetDocument,
  expectedRevision: number
): Promise<void> => {
  const db = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    const store = tx.objectStore(STORE_NAME)
    let settled = false
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      reject(error)
    }

    tx.oncomplete = () => {
      if (!settled) {
        settled = true
        resolve()
      }
    }
    tx.onerror = () => fail(tx.error ?? new Error('Could not save sheet'))
    tx.onabort = () => fail(tx.error ?? new Error('Could not save sheet'))

    const read = store.get(next.id)
    read.onerror = () => fail(read.error ?? new Error('Could not read sheet'))
    read.onsuccess = () => {
      const current = normalizeSheetDocument(read.result)
      if (!current) {
        fail(new Error('Sheet no longer exists'))
        tx.abort()
        return
      }
      if (current.revision !== expectedRevision) {
        fail(new SheetRevisionConflictError(current.revision))
        tx.abort()
        return
      }
      const write = store.put(next)
      write.onerror = () => fail(write.error ?? new Error('Could not save sheet'))
    }
  })
}

export const deleteStoredSheet = async (id: string): Promise<void> => {
  const db = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Could not delete sheet'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not delete sheet'))
    tx.objectStore(STORE_NAME).delete(id)
  })
}
