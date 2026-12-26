import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Download, File, Folder, Trash2 } from 'lucide-react'
import { api, listUrl, type Listing } from '../lib/api.ts'
import { formatDate, formatSize } from '../lib/format.ts'

/** Lista de um diretório, com "carregar mais". Respostas de um diretório já abandonado são ignoradas. */
export function useListing(base: string, path: string, enabled = true) {
  const [listing, setListing] = useState<Listing | null>(null)
  const [error, setError] = useState('')
  const request = useRef(0)

  const load = useCallback(async (cursor?: string) => {
    const id = ++request.current
    setError('')
    try {
      const page = await api<Listing>('GET', listUrl(base, path, cursor))
      if (id !== request.current) return
      setListing(old => (cursor && old
        ? { folders: [...old.folders, ...page.folders], files: [...old.files, ...page.files], cursor: page.cursor }
        : page))
    } catch (e) {
      if (id === request.current) setError((e as Error).message)
    }
  }, [base, path])

  useEffect(() => {
    setListing(null)
    if (enabled) load()
    return () => { request.current++ }
  }, [load, enabled])

  return { listing, error, reload: () => load(), loadMore: () => load(listing?.cursor) }
}

export function Breadcrumb({ root, path, onOpen }: { root: string; path: string; onOpen(path: string): void }) {
  const parts = path ? path.split('/') : []
  return (
    <nav aria-label="Caminho" className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
      {[root, ...parts].map((name, i) => {
        const last = i === parts.length
        return (
          <span key={i} className="flex min-w-0 items-center gap-1">
            {i > 0 && <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />}
            {last
              ? <span aria-current="page" className="break-all font-semibold">{name}</span>
              : <button type="button" className="break-all rounded py-1 text-accent hover:underline" onClick={() => onOpen(parts.slice(0, i).join('/'))}>{name}</button>}
          </span>
        )
      })}
    </nav>
  )
}

interface Props {
  state: ReturnType<typeof useListing>
  onOpenFolder(name: string): void
  onDownload?(name: string): void
  onDelete?(name: string): void
  folderAction?(name: string): ReactNode
}

export function FileList({ state, onOpenFolder, onDownload, onDelete, folderAction }: Props) {
  const { listing, error, reload, loadMore } = state
  if (error) {
    return (
      <div className="panel p-6 text-sm">
        <p role="alert" className="text-danger">{error}</p>
        <button type="button" className="btn mt-4" onClick={reload}>Tentar de novo</button>
      </div>
    )
  }
  if (!listing) return <p className="panel p-6 text-sm text-muted" role="status">Carregando…</p>
  if (!listing.folders.length && !listing.files.length) return <p className="panel p-6 text-sm text-muted">Esta pasta está vazia.</p>

  return (
    <div className="panel">
      <ul className="divide-y divide-line">
        {listing.folders.map(name => (
          <li key={`${name}/`} className="flex items-center gap-2 px-2 hover:bg-accent-soft/50">
            <button type="button" onClick={() => onOpenFolder(name)} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 px-2 text-left">
              <Folder className="size-5 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 break-words text-sm font-medium">{name}</span>
            </button>
            {folderAction?.(name)}
          </li>
        ))}
        {listing.files.map(f => (
          <li key={f.name} className="flex min-h-12 items-center gap-2 px-2">
            <File className="mx-2 size-5 shrink-0 text-muted" aria-hidden />
            <div className="min-w-0 flex-1 py-2">
              <p className="break-words text-sm">{f.name}</p>
              <p className="text-xs tabular-nums text-muted">{formatSize(f.size)} · {formatDate(f.modifiedAt)}</p>
            </div>
            {onDownload && (
              <button type="button" className="icon-btn" aria-label={`Baixar ${f.name}`} title="Baixar" onClick={() => onDownload(f.name)}><Download className="size-4.5" /></button>
            )}
            {onDelete && (
              <button type="button" className="icon-btn hover:text-danger" aria-label={`Remover ${f.name}`} title="Remover" onClick={() => onDelete(f.name)}><Trash2 className="size-4.5" /></button>
            )}
          </li>
        ))}
      </ul>
      {listing.cursor && <div className="border-t border-line p-3"><button type="button" className="btn w-full" onClick={loadMore}>Carregar mais</button></div>}
    </div>
  )
}
