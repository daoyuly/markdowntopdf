import { gzipSync, Gunzip } from 'fflate'
import { apiUrl } from './api'
import { createLocalDocument, type LocalDocument } from '../utils/localDocuments'
import { reopenSharedDocument, saveSharedDocument } from '../stores/editorStore'
import { buildSharePackage, parseSharePackage, restoreSharePackage, type SharePackage } from '../utils/sharePackage'

export { shareResourceFlags } from '../utils/sharePackage'

export interface ShareRecord {
  id: string
  documentId: string
  title: string
  expiresAt: number
  degraded: boolean
  deleteToken: string
  key: string
}

const PREFIX = 'mdp_share_v1:'
const LIMIT = 5 * 1024 * 1024
const UNPACKED_LIMIT = 32 * 1024 * 1024
const validId = (id: string) => /^[a-f0-9]{32}$/.test(id)
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export const shareUrl = ({ id, key }: ShareRecord) => `${location.origin}/s/${id}#${key}`

export const listShares = (): ShareRecord[] => {
  const records: ShareRecord[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(PREFIX)) continue
      try {
        const record = JSON.parse(localStorage.getItem(key) ?? 'null')
        if (record && validId(record.id) && key === PREFIX + record.id &&
            typeof record.title === 'string' && typeof record.deleteToken === 'string' &&
            typeof record.key === 'string' && Number.isFinite(record.expiresAt)) records.push(record)
      } catch { /* Ignore one corrupt entry. */ }
    }
  } catch { /* Storage may be disabled. */ }
  return records.sort((a, b) => b.expiresAt - a.expiresAt)
}

async function request<T>(path: string, init: RequestInit, read: (response: Response) => Promise<T>) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 45000)
  try {
    const response = await fetch(apiUrl('/api/shares' + path), {
      ...init, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      redirect: 'error', signal: controller.signal,
    })
    if (init.method !== 'DELETE' || ![404, 410].includes(response.status)) checkResponse(response)
    return await read(response)
  } catch (error) {
    if (error instanceof Error && ['expired', 'tooLarge', 'rate'].includes(error.message)) throw error
    throw new Error('network')
  } finally {
    clearTimeout(timeout)
  }
}

function checkResponse(response: Response) {
  if (response.ok) return
  switch (response.status) {
    case 404: case 410: throw new Error('expired')
    case 413: throw new Error('tooLarge')
    case 429: throw new Error('rate')
    default: throw new Error('network')
  }
}

export async function revokeShare(record: ShareRecord) {
  if (!validId(record.id)) throw new Error('invalid')
  await request('/' + record.id, {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + record.deleteToken },
  }, async () => undefined)
  localStorage.removeItem(PREFIX + record.id)
}

export async function createShare(doc: LocalDocument, days: number, fullSheets: boolean, includeDrawingSources = false): Promise<ShareRecord> {
  if (!globalThis.crypto?.subtle) throw new Error('unsupported')
  if (![1, 7, 30].includes(days)) throw new Error('invalid')
  const pkg = await buildSharePackage(doc, fullSheets, includeDrawingSources)
  const bytes = new TextEncoder().encode(JSON.stringify(pkg))
  if (bytes.length > UNPACKED_LIMIT) throw new Error('tooLarge')
  const compressed = gzipSync(bytes)
  if (compressed.length > LIMIT) throw new Error('tooLarge')
  const secret = crypto.getRandomValues(new Uint8Array(32))
  const key = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, compressed.slice().buffer)
  const { id, expiresAt, deleteToken } = await request('?days=' + days, {
    method: 'POST', body: new Blob([iv, encrypted], { type: 'application/octet-stream' }),
  }, response => response.json())
  if (!validId(id) || !Number.isFinite(expiresAt) || typeof deleteToken !== 'string') throw new Error('network')
  const record = { id, expiresAt, deleteToken, key: encode(secret), title: doc.title, documentId: doc.id, degraded: pkg.degraded }
  try {
    localStorage.setItem(PREFIX + id, JSON.stringify(record))
  } catch {
    // Don't hand out a link if the sender cannot retain its revocation token.
    await revokeShare(record).catch(() => undefined)
    throw new Error('quota')
  }
  return record
}

// Decompress incrementally. Never allocate based on the sender's gzip size header.
function unpack(compressed: Uint8Array) {
  let total = 0
  const parts: Uint8Array[] = []
  const stream = new Gunzip(chunk => {
    total += chunk.length
    if (total > UNPACKED_LIMIT) throw new Error('tooLarge')
    parts.push(chunk)
  })
  for (let offset = 0; offset < compressed.length; offset += 4096) {
    stream.push(compressed.subarray(offset, offset + 4096), offset + 4096 >= compressed.length)
  }
  const result = new Uint8Array(total)
  let cursor = 0
  for (const part of parts) {
    result.set(part, cursor)
    cursor += part.length
  }
  return parseSharePackage(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(result)))
}

async function loadPackage(id: string, secret: Uint8Array): Promise<SharePackage> {
  const data = await request('/' + id, {}, response => response.arrayBuffer())
  if (data.byteLength <= 28 || data.byteLength > LIMIT + 28) throw new Error('invalid')
  try {
    const key = await crypto.subtle.importKey('raw', secret.slice().buffer, 'AES-GCM', false, ['decrypt'])
    const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12))
    return unpack(new Uint8Array(bytes))
  } catch {
    throw new Error('invalid')
  }
}

export class CopyStorageError extends Error {
  constructor(readonly backup: SharePackage) { super('quota') }
}

export async function receiveShare(id: string, fragment: string, again = false) {
  if (!globalThis.crypto?.subtle) throw new Error('unsupported')
  if (!validId(id) || !/^[\w-]{43}$/.test(fragment)) throw new Error('invalid')
  const secret = Uint8Array.from(atob(fragment.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  if (encode(secret) !== fragment) throw new Error('invalid')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id + ':' + fragment))
  const fingerprint = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  const existing = { existing: true, degraded: false }
  const reopen = async () => {
    if (again) return false
    try { return await reopenSharedDocument(fingerprint) }
    catch { return false } // Still offer a backup if local storage is unavailable.
  }
  if (await reopen()) return existing
  const pkg = await loadPackage(id, secret)
  const receive = async () => {
    // The download may have raced another tab importing this same snapshot.
    if (await reopen()) return existing
    const doc = createLocalDocument({ title: pkg.title })
    try {
      const restored = await restoreSharePackage(pkg, doc.id)
      try {
        await saveSharedDocument({ ...doc, content: restored.content, shareFingerprint: fingerprint })
      } catch (error) {
        await restored.rollback()
        throw error
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'invalid') throw error
      throw new CopyStorageError(pkg)
    }
    return { existing: false, degraded: pkg.degraded }
  }
  // Concurrent opens of the same URL should create just one initial copy.
  return navigator.locks ? navigator.locks.request('mdp-share-import:' + fingerprint, receive) : receive()
}
