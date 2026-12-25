import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CheckCircle2, Loader2, X } from 'lucide-react'
import { strToU8, zipSync } from 'fflate'
import { useShareText } from '../i18n/share'
import { CopyStorageError, receiveShare } from '../services/shares'

type ImportResult = Awaited<ReturnType<typeof receiveShare>>
type Status = 'receiving' | 'received' | 'existing' | 'expired' | 'invalid' | 'network' |
  'quota' | 'unsupported' | 'rate' | 'closed'

function downloadBackup(error: CopyStorageError) {
  const pkg = error.backup
  const bytes = zipSync({
    'document.md': strToU8(pkg.content),
    'snapshot.json': strToU8(JSON.stringify(pkg)),
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: 'application/zip' }))
  link.download = 'markdown-copy.zip'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export default function ShareReceiver() {
  const s = useShareText()
  const navigate = useNavigate()
  const location = useLocation()
  const [status, setStatus] = useState<Status>('receiving')
  const [degraded, setDegraded] = useState(false)
  const [backup, setBackup] = useState<CopyStorageError>()
  // Store the key in memory only, never in history.state or analytics.
  const source = useRef({ id: '', key: '' })
  const pending = useRef<Promise<ImportResult> | null>(null)

  const run = (again: boolean) => {
    if (pending.current) return
    setBackup(undefined)
    setStatus('receiving')
    const { id, key } = source.current
    const task = receiveShare(id, key, again)
    pending.current = task
    void task.then(result => {
      if (pending.current !== task) return
      setStatus(result.existing ? 'existing' : 'received')
      setDegraded(result.degraded)
      navigate('/', { replace: true })
    }).catch(error => {
      if (pending.current !== task) return
      if (error instanceof CopyStorageError) setBackup(error)
      switch (error?.message) {
        case 'expired': case 'invalid': case 'unsupported': case 'quota': case 'rate':
          setStatus(error.message)
          break
        default: setStatus('network')
      }
    }).finally(() => {
      if (pending.current === task) pending.current = null
    })
  }

  useEffect(() => {
    if (!location.pathname.startsWith('/s/')) return
    const id = location.pathname.slice(3).replace(/\/$/, '')
    const key = location.hash.slice(1)
    if (source.current.id !== id || source.current.key !== key) pending.current = null
    source.current = { id, key }
    run(false)
  }, [location.pathname, location.hash])

  const close = () => {
    source.current = { id: '', key: '' }
    setStatus('closed')
    setBackup(undefined)
    if (location.pathname !== '/') navigate('/', { replace: true })
  }

  if (status === 'closed' || (location.pathname !== '/' && !location.pathname.startsWith('/s/'))) return null
  const success = status === 'received' || status === 'existing'
  const action = 'rounded-lg bg-[#315749] px-4 py-2 text-sm text-white hover:bg-[#234436]'
  if (success) {
    return (
      <div role="status" data-testid="share-notice" className="fixed inset-x-3 bottom-6 z-[90] mx-auto flex w-fit max-w-[94vw] flex-wrap items-center justify-center gap-3 rounded-xl border border-[#d6ded3] bg-[#fbfcf8] px-4 py-3 text-sm text-[#254237] shadow-lg">
        <CheckCircle2 size={18} aria-hidden />
        <span className="max-w-md">{s[status]}{degraded && <span className="block">{s.degraded}</span>}</span>
        {status === 'existing' && <button data-testid="share-again" className={action} onClick={() => run(true)}>{s.copyAgain}</button>}
        <button aria-label={s.close} onClick={close} className="p-2"><X size={18} /></button>
      </div>
    )
  }
  return (
    <main className="fixed inset-0 z-[90] grid place-items-center bg-[#f5f5ee] p-6 text-[#274637]">
      <section className="max-w-md text-center">
        {status === 'receiving' && <Loader2 className="mx-auto mb-4 animate-spin" />}
        <p role="status" data-testid="share-status" className="text-lg leading-relaxed">{s[status]}</p>
        {status !== 'receiving' && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {backup && <button data-testid="share-backup" className={action} onClick={() => downloadBackup(backup)}>{s.download}</button>}
            {['network', 'quota', 'rate'].includes(status) && <button className={action} onClick={() => run(location.pathname === '/')}>{s.retry}</button>}
            <button onClick={close} className="p-2 underline">{s.home}</button>
          </div>
        )}
      </section>
    </main>
  )
}
