import { useRef, useState, type FormEvent } from 'react'
import { FolderPlus, Upload } from 'lucide-react'
import { api, putFile } from '../lib/api.ts'
import { Modal } from './Modal.tsx'

interface UploadItem { id: number; name: string; progress: number; status: 'sending' | 'done' | 'error'; error?: string }

let nextId = 1

/** Enviar arquivos e criar pastas em `path`. base: "/admin" ou "/public/{link}". foldersOnly: aqui só dá para criar pastas */
export function UploadArea({ base, path, maxUploadMb, foldersOnly = false, onChange, onOpenFolder }: {
  base: string; path: string; maxUploadMb: number; foldersOnly?: boolean; onChange(): void; onOpenFolder(path: string): void
}) {
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [dragging, setDragging] = useState(false)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  // Ao fim do envio, recarrega a pasta que estiver aberta (pode não ser mais a do envio)
  const latestOnChange = useRef(onChange)
  latestOnChange.current = onChange

  const patch = (id: number, change: Partial<UploadItem>) => setUploads(list => list.map(u => (u.id === id ? { ...u, ...change } : u)))

  async function send(files: File[]) {
    const queue = files.map(file => ({ id: nextId++, file }))
    const added = queue.map(({ id, file }): UploadItem => ({ id, name: file.name, progress: 0, status: 'sending' }))
    setUploads(list => [...added, ...list])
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
    latestOnChange.current()
  }

  async function createFolder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name')).trim()
    setBusy(true)
    setError('')
    try {
      await api('POST', `${base}/folders`, { path, name })
      setCreating(false)
      onOpenFolder(path ? `${path}/${name}` : name)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {/* Sem o preventDefault, o navegador abriria o arquivo solto aqui */}
      <section aria-label={foldersOnly ? 'Criar pastas' : 'Enviar arquivos'}
        onDragOver={e => { e.preventDefault(); if (foldersOnly) e.dataTransfer.dropEffect = 'none'; else setDragging(true) }} onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); if (!foldersOnly) send([...e.dataTransfer.files]) }}
        className={`rounded-xl border-2 border-dashed p-5 text-center ${dragging ? 'border-accent bg-accent-soft' : 'border-line'}`}>
        <div className="flex flex-wrap justify-center gap-2">
          {!foldersOnly && <button type="button" className="btn btn-primary" onClick={() => input.current!.click()}><Upload className="size-4" /> Enviar arquivos</button>}
          <button type="button" className="btn" onClick={() => { setError(''); setCreating(true) }}><FolderPlus className="size-4" /> Nova pasta</button>
        </div>
        <p className="mt-3 text-xs text-muted">
          {foldersOnly ? 'Abra ou crie uma pasta para enviar arquivos.' : `Ou arraste para cá. Até ${maxUploadMb.toLocaleString('pt-BR')} MB por arquivo.`}
        </p>
        <input ref={input} type="file" multiple hidden aria-label="Escolher arquivos" onChange={e => { send([...e.target.files!]); e.target.value = '' }} />
      </section>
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
    </>
  )
}
