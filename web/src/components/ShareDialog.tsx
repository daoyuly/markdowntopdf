import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Check, Copy, Link2, Loader2, Lock, Share2, X } from 'lucide-react'
import { useShareText } from '../i18n/share'
import { useEditorStore } from '../stores/editorStore'
import type { ShareRecord } from '../services/shares'
import './ShareDialog.css'

interface Props {
  documentId?: string
  onClose: () => void
}

type Service = typeof import('../services/shares')

export default function ShareDialog({ documentId, onClose }: Props) {
  const s = useShareText()
  const { i18n } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const [service, setService] = useState<Service>()
  const [records, setRecords] = useState<ShareRecord[]>([])
  const [sourceId, setSourceId] = useState(documentId)
  const docs = useEditorStore(state => state.documents)
  const doc = docs.find(d => d.id === sourceId)
  const [days, setDays] = useState(7)
  const [fullSheets, setFullSheets] = useState(false)
  const [includeDrawings, setIncludeDrawings] = useState(false)
  const content = doc?.content
  const resources = useMemo(() => content ? service?.shareResourceFlags(content) : undefined, [service, content])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<ShareRecord>()
  const [copied, setCopied] = useState(false)
  const [now, setNow] = useState(Date.now)
  const locale = i18n.resolvedLanguage ?? i18n.language
  const duration = new Intl.NumberFormat(locale, { style: 'unit', unit: 'day', unitDisplay: 'long' })
  const expiry = (item: ShareRecord) => new Date(item.expiresAt).toLocaleString(locale, {
    dateStyle: 'medium', timeStyle: 'short',
  })

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useEffect(() => {
    let cancelled = false
    import('../services/shares').then(module => {
      if (!cancelled) setService(module)
    }).catch(() => { if (!cancelled) setError(s.network) })
    return () => { cancelled = true }
  }, [s.network])

  useEffect(() => {
    if (!service) return
    const refresh = () => {
      const shares = service.listShares()
      setRecords(shares)
      setSelected(current => shares.find(item => item.id === current?.id))
      setNow(Date.now())
    }
    refresh()
    window.addEventListener('storage', refresh)
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => {
      window.removeEventListener('storage', refresh)
      window.clearInterval(timer)
    }
  }, [service])

  const switchView = (id?: string) => {
    setSourceId(id)
    setFullSheets(false)
    setIncludeDrawings(false)
    setSelected(undefined)
    setError('')
    setCopied(false)
    if (service) setRecords(service.listShares())
  }

  const copy = async (item: ShareRecord) => {
    if (!service) return
    setSelected(item)
    setCopied(false)
    setError('')
    try {
      await navigator.clipboard.writeText(service.shareUrl(item))
      setCopied(true)
    } catch {
      // Display a selectable link when clipboard permission is denied.
    }
  }

  const run = async (action: () => Promise<void>) => {
    setError('')
    setBusy(true)
    try {
      await action()
    } catch (err) {
      const code = err instanceof Error ? err.message : ''
      switch (code) {
        case 'tooLarge': case 'quota': case 'rate': case 'unsupported': case 'invalid':
          setError(s[code])
          break
        default: setError(s.network)
      }
    } finally {
      setBusy(false)
    }
  }

  const shareViaDevice = async (item: ShareRecord) => {
    if (!service) return
    try {
      await navigator.share({ title: item.title, url: service.shareUrl(item) })
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) setCopied(false)
    }
  }

  const linkPanel = (item: ShareRecord) => service && (
    <div className="share-link">
      <p role="status">{copied ? <><Check size={16} /> {s.copied}</> : s.manual}</p>
      <input data-testid="share-url" aria-label={s.copy} dir="ltr" readOnly value={service.shareUrl(item)}
        onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />
      {item.degraded && <p>{s.degraded}</p>}
      <div className="share-buttons">
        <button data-testid="share-copy" className="share-primary" onClick={() => void copy(item)}>
          <Copy size={16} /> {s.copy}
        </button>
        {typeof navigator.share === 'function' && (
          <button data-testid="share-native" onClick={() => void shareViaDevice(item)}>
            <Share2 size={16} /> {s.action}
          </button>
        )}
      </div>
    </div>
  )

  return createPortal(
    <dialog ref={dialog} className="share-dialog" aria-labelledby="share-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
      onClick={event => { if (!busy && event.target === event.currentTarget) onClose() }}>
      <div className="share-content">
        <div className="share-heading">
          <h2 id="share-title">{doc ? s.title : s.manage}</h2>
          <button data-testid="share-close" disabled={busy} aria-label={s.close} onClick={onClose}><X size={19} /></button>
        </div>
        {doc ? (
          <>
            <h3 dir="auto">{doc.title}</h3>
            {selected ? (
              <>
                <p>{s.lifetime} · {expiry(selected)}</p>
                {selected.expiresAt > now ? linkPanel(selected) : <p>{s.expired}</p>}
              </>
            ) : (
              <>
                <p className="share-info"><Lock size={16} />{s.warning}</p>
                <label className="share-duration">
                  {s.lifetime}
                  <select data-testid="share-days" disabled={busy} value={days} onChange={e => setDays(Number(e.target.value))}>
                    {[1, 7, 30].map(n => <option key={n} value={n}>{duration.format(n)}</option>)}
                  </select>
                </label>
                {resources?.hasSheets && (
                  <label className="share-check">
                    <input data-testid="share-full-sheets" type="checkbox" checked={fullSheets} disabled={busy}
                      onChange={e => setFullSheets(e.target.checked)} />
                    {s.full}
                  </label>
                )}
                {resources?.hasDrawings && (
                  <label className="share-check">
                    <input data-testid="share-drawing-sources" type="checkbox" checked={includeDrawings} disabled={busy}
                      onChange={e => setIncludeDrawings(e.target.checked)} />
                    {s.drawings}
                  </label>
                )}
                <button data-testid="share-create" className="share-primary" disabled={busy || !service || !doc.content.trim()}
                  onClick={() => service && void run(async () => {
                    const item = await service.createShare(doc, days,
                      fullSheets && !!resources?.hasSheets, includeDrawings && !!resources?.hasDrawings)
                    await copy(item)
                  })}>
                  {busy ? <Loader2 className="animate-spin" size={17} /> : <Link2 size={17} />} {s.create}
                </button>
              </>
            )}
            <button className="share-secondary" disabled={busy} onClick={() => switchView()}>{s.manage}</button>
          </>
        ) : (
          <>
            <p>{s.privacy}</p>
            {service && !records.length && <p>{s.empty}</p>}
            {records.map(item => {
              const expired = item.expiresAt <= now
              return (
                <section key={item.id}>
                  <h3 dir="auto">{item.title}</h3>
                  <p>{expired ? s.expired : s.lifetime} · {expiry(item)}</p>
                  <div className="share-buttons">
                    {!expired && selected?.id !== item.id && (
                      <button data-testid="share-copy" disabled={busy} onClick={() => void copy(item)}>{s.copy}</button>
                    )}
                    {docs.some(d => d.id === item.documentId) && (
                      <button data-testid="share-reshare" disabled={busy} onClick={() => switchView(item.documentId)}>{s.reshare}</button>
                    )}
                    {!expired && <button className="share-danger" data-testid="share-revoke" disabled={busy}
                      onClick={() => {
                        if (service && window.confirm(s.confirm)) void run(async () => {
                          await service.revokeShare(item)
                          switchView()
                        })
                      }}>{s.revoke}</button>}
                  </div>
                  {!expired && selected?.id === item.id && linkPanel(item)}
                </section>
              )
            })}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>,
    document.body
  )
}
