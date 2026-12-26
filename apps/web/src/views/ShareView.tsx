import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { api, startDownload, type Permission } from '../lib/api.ts'
import { formatDate } from '../lib/format.ts'
import { Breadcrumb, FileList, useListing } from '../components/FileList.tsx'
import { ConfirmModal } from '../components/Modal.tsx'
import { UploadArea } from '../components/UploadArea.tsx'

interface Info { name: string; permissions: Permission[]; maxUploadMb: number; expiresAt: string }

export function ShareView() {
  const { slug = '' } = useParams()
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api<Info>('GET', `/public/${encodeURIComponent(slug)}`).then(setInfo, e => setError(e.message))
  }, [slug])

  if (error) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 text-center">
        <h1 className="text-xl font-semibold">{error}</h1>
        <p className="mt-2 text-sm text-muted">Confira o endereço ou peça um novo link a quem compartilhou com você.</p>
      </main>
    )
  }
  if (!info) return <p role="status" className="p-8 text-center text-sm text-muted">Carregando…</p>
  return <Share slug={slug} info={info} />
}

function Share({ slug, info }: { slug: string; info: Info }) {
  const base = `/public/${encodeURIComponent(slug)}`
  const can = (p: Permission) => info.permissions.includes(p)
  const [params, setParams] = useSearchParams()
  const path = params.get('pasta') ?? ''
  const open = (p: string) => setParams(p ? { pasta: p } : {})
  const full = (name: string) => (path ? `${path}/${name}` : name)
  const state = useListing(base, path, can('view'))

  const [deleting, setDeleting] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(task: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await task() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const download = (name: string) => run(async () => startDownload((await api<{ url: string }>('POST', `${base}/download`, { path: full(name) })).url))
  const remove = () => run(async () => {
    await api('POST', `${base}/delete`, { path: full(deleting!) })
    setDeleting(null)
    state.reload()
  })
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <header className="mb-6">
        <h1 className="break-words text-2xl font-semibold">{info.name}</h1>
        <p className="mt-1 text-sm text-muted">Disponível até {formatDate(info.expiresAt)}</p>
      </header>
      <main className="space-y-4">
        {can('upload') && <UploadArea base={base} path={path} maxUploadMb={info.maxUploadMb} onChange={() => { if (can('view')) state.reload() }} onOpenFolder={open} />}
        {error && !deleting && <p role="alert" className="text-sm text-danger">{error}</p>}
        {(can('view') || path) && <Breadcrumb root={info.name} path={path} onOpen={open} />}
        {can('view') && (
          <FileList state={state} onOpenFolder={name => open(full(name))}
            onDownload={can('download') ? download : undefined}
            onDelete={can('delete') ? name => { setError(''); setDeleting(name) } : undefined} />
        )}
      </main>
      {deleting && (
        <ConfirmModal title="Remover arquivo" action="Remover" error={error} busy={busy} onConfirm={remove} onClose={() => setDeleting(null)}
          text={<><strong className="text-ink">{deleting}</strong> será apagado para todos e você não poderá recuperá-lo.</>} />
      )}
    </div>
  )
}
