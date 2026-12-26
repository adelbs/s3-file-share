import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { FolderPlus, Upload } from 'lucide-react'
import { api, putFile, startDownload, type Permission } from '../lib/api.ts'
import { formatDate } from '../lib/format.ts'
import { Breadcrumb, FileList, useListing } from '../components/FileList.tsx'
import { ConfirmModal, Modal } from '../components/Modal.tsx'

interface Info { name: string; permissions: Permission[]; maxUploadMb: number; expiresAt: string }
interface UploadItem { id: number; name: string; progress: number; status: 'sending' | 'done' | 'error'; error?: string }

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

let nextId = 1

function Share({ slug, info }: { slug: string; info: Info }) {
  const base = `/public/${encodeURIComponent(slug)}`
  const can = (p: Permission) => info.permissions.includes(p)
  const [params, setParams] = useSearchParams()
  const path = params.get('pasta') ?? ''
  const open = (p: string) => setParams(p ? { pasta: p } : {})
  const full = (name: string) => (path ? `${path}/${name}` : name)
  const state = useListing(base, path, can('view'))

  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [dragging, setDragging] = useState(false)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // Ao fim do envio, recarrega a pasta que estiver aberta (pode não ser mais a do envio)
  const reload = useRef(state.reload)
  reload.current = state.reload

  const patch = (id: number, change: Partial<UploadItem>) => setUploads(list => list.map(u => (u.id === id ? { ...u, ...change } : u)))

  async function send(files: File[]) {
    const items = files.map(file => ({ id: nextId++, file }))
    setUploads(list => [...items.map(({ id, file }): UploadItem => ({ id, name: file.name, progress: 0, status: 'sending' })), ...list])
    const queue = [...items]
    // Três envios por vez
    await Promise.all([1, 2, 3].map(async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const { id, file } = item
        try {
          const { url, headers } = await api<{ url: string; headers: Record<string, string> }>('POST', `${base}/upload`, { path, name: file.name, size: file.size })
          await putFile(url, headers, file, progress => patch(id, { progress }))
          patch(id, { status: 'done', progress: 1 })
        } catch (e) {
          patch(id, { status: 'error', error: (e as Error).message })
        }
      }
    }))
    if (can('view')) reload.current()
  }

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
  const createFolder = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name')).trim()
    run(async () => {
      await api('POST', `${base}/folders`, { path, name })
      setCreating(false)
      open(full(name))
    })
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <header className="mb-6">
        <h1 className="break-words text-2xl font-semibold">{info.name}</h1>
        <p className="mt-1 text-sm text-muted">Disponível até {formatDate(info.expiresAt)}</p>
      </header>
      <main className="space-y-4">
        {can('upload') && (
          <section aria-label="Enviar arquivos"
            onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
            onDrop={e => { e.preventDefault(); setDragging(false); send([...e.dataTransfer.files]) }}
            className={`rounded-xl border-2 border-dashed p-5 text-center ${dragging ? 'border-accent bg-accent-soft' : 'border-line'}`}>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className="btn btn-primary" onClick={() => input.current!.click()}><Upload className="size-4" /> Enviar arquivos</button>
              <button type="button" className="btn" onClick={() => { setError(''); setCreating(true) }}><FolderPlus className="size-4" /> Nova pasta</button>
            </div>
            <p className="mt-3 text-xs text-muted">Ou arraste para cá. Até {info.maxUploadMb.toLocaleString('pt-BR')} MB por arquivo.</p>
            <input ref={input} type="file" multiple hidden aria-label="Escolher arquivos" onChange={e => { send([...e.target.files!]); e.target.value = '' }} />
          </section>
        )}
        {uploads.length > 0 && (
          <ul className="panel divide-y divide-line" aria-label="Envios">
            {uploads.map(u => (
              <li key={u.id} className="px-4 py-3 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">{u.name}</span>
                  <span className={`shrink-0 tabular-nums ${u.status === 'error' ? 'text-danger' : 'text-muted'}`}>
                    {u.status === 'done' ? 'Enviado' : u.status === 'error' ? 'Não enviado' : `${Math.round(u.progress * 100)}%`}
                  </span>
                </div>
                {u.status === 'sending' && <progress className="mt-2 h-1.5 w-full accent-accent" value={u.progress} aria-label={`Enviando ${u.name}`} />}
                {u.error && <p role="alert" className="mt-1 text-xs text-danger">{u.error}</p>}
              </li>
            ))}
          </ul>
        )}
        {error && !creating && !deleting && <p role="alert" className="text-sm text-danger">{error}</p>}
        {(can('view') || path) && <Breadcrumb root={info.name} path={path} onOpen={open} />}
        {can('view') && (
          <FileList state={state} onOpenFolder={name => open(full(name))}
            onDownload={can('download') ? download : undefined}
            onDelete={can('delete') ? name => { setError(''); setDeleting(name) } : undefined} />
        )}
      </main>
      {creating && (
        <Modal title="Nova pasta" onClose={() => setCreating(false)}>
          <form onSubmit={createFolder}>
            <label htmlFor="folder" className="label">Nome</label>
            <input id="folder" name="name" className="field" required maxLength={100} autoComplete="off" />
            {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className="btn" onClick={() => setCreating(false)}>Cancelar</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>Criar pasta</button>
            </div>
          </form>
        </Modal>
      )}
      {deleting && (
        <ConfirmModal title="Remover arquivo" action="Remover" error={error} busy={busy} onConfirm={remove} onClose={() => setDeleting(null)}
          text={<><strong className="text-ink">{deleting}</strong> será apagado para todos e você não poderá recuperá-lo.</>} />
      )}
    </div>
  )
}
