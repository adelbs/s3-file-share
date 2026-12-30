import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ExternalLink, Link2, LogOut, Pencil, Trash2 } from 'lucide-react'
import { api, session, startDownload, type Link } from '../lib/api.ts'
import { formatDate, permissionLabels } from '../lib/format.ts'
import { Breadcrumb, FileList, useListing } from '../components/FileList.tsx'
import { CopyButton, LinkForm } from '../components/LinkForm.tsx'
import { ConfirmModal } from '../components/Modal.tsx'
import { UploadArea } from '../components/UploadArea.tsx'
import { LoginView } from './LoginView.tsx'

export function AdminView() {
  const [logged, setLogged] = useState(() => !!session.get())
  const [params, setParams] = useSearchParams()
  if (!logged) return <LoginView onLogin={() => setLogged(true)} />

  const tab = params.get('aba') === 'links' ? 'links' : 'arquivos'
  async function logout() {
    await api('POST', '/auth/logout').catch(() => {})
    session.clear()
    setLogged(false)
  }
  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <header className="mb-6 flex items-center gap-2 border-b border-line">
        <nav className="flex flex-1 gap-1" aria-label="Seções">
          {([['arquivos', 'Arquivos'], ['links', 'Links']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setParams(id === 'links' ? { aba: 'links' } : {})}
              className={`-mb-px min-h-11 border-b-2 px-4 text-sm font-medium ${tab === id ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'}`}>
              {label}
            </button>
          ))}
        </nav>
        <button type="button" className="icon-btn" aria-label="Sair" title="Sair" onClick={logout}><LogOut className="size-4.5" /></button>
      </header>
      <main>{tab === 'links' ? <Links /> : <Files />}</main>
    </div>
  )
}

function Files() {
  const [params, setParams] = useSearchParams()
  const path = params.get('pasta') ?? ''
  const open = (p: string) => setParams(p ? { pasta: p } : {})
  const full = (name: string) => (path ? `${path}/${name}` : name)
  const state = useListing('/admin', path)
  const [sharing, setSharing] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState<{ name: string; folder: boolean } | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [busy, setBusy] = useState(false)
  const askDelete = (name: string, folder: boolean) => { setDeleteError(''); setDeleting({ name, folder }) }

  async function remove() {
    setBusy(true)
    setDeleteError('')
    try {
      await api('POST', deleting!.folder ? '/admin/folders/delete' : '/admin/delete', { path: full(deleting!.name) })
      setDeleting(null)
      state.reload()
    } catch (e) {
      setDeleteError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function download(name: string) {
    setError('')
    try {
      startDownload((await api<{ url: string }>('POST', '/admin/download', { path: full(name) })).url)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <>
      <div className="mb-4 flex min-h-10 flex-wrap items-center justify-between gap-3">
        <h1 className="sr-only">Arquivos do bucket</h1>
        <Breadcrumb root="Bucket" path={path} onOpen={open} />
        {path && <button type="button" className="btn btn-primary" onClick={() => setSharing(path)}><Link2 className="size-4" /> Compartilhar esta pasta</button>}
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
      <div className="mb-4 space-y-4">
        <UploadArea base="/admin" path={path} maxUploadMb={5120} foldersOnly={!path} onChange={state.reload} onOpenFolder={open} />
      </div>
      <FileList state={state} onOpenFolder={name => open(full(name))} onDownload={download} onDelete={name => askDelete(name, false)}
        folderAction={name => <>
          <button type="button" className="icon-btn" aria-label={`Compartilhar ${name}`} title="Compartilhar" onClick={() => setSharing(full(name))}><Link2 className="size-4.5" /></button>
          <button type="button" className="icon-btn hover:text-danger" aria-label={`Remover ${name}`} title="Remover pasta vazia" onClick={() => askDelete(name, true)}><Trash2 className="size-4.5" /></button>
        </>} />
      {deleting && (
        <ConfirmModal title={deleting.folder ? 'Remover pasta' : 'Remover arquivo'} action="Remover" error={deleteError} busy={busy} onConfirm={remove} onClose={() => setDeleting(null)}
          text={deleting.folder
            ? <>A pasta <strong className="text-ink">{deleting.name}</strong> será removida. Só é possível remover pastas vazias.</>
            : <><strong className="text-ink">{deleting.name}</strong> será apagado para todos e não poderá ser recuperado.</>} />
      )}
      {sharing && <LinkForm path={sharing} onClose={() => setSharing(null)} />}
    </>
  )
}

function Links() {
  const [links, setLinks] = useState<Link[] | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Link | null>(null)
  const [deleting, setDeleting] = useState<Link | null>(null)
  const [deleteError, setDeleteError] = useState('')

  const load = () => api<{ links: Link[] }>('GET', '/admin/links').then(r => { setLinks(r.links); setError('') }, e => setError(e.message))
  useEffect(() => { load() }, [])

  async function remove() {
    try {
      await api('DELETE', `/admin/links/${deleting!.slug}`)
      setDeleting(null)
      load()
    } catch (e) {
      setDeleteError((e as Error).message)
    }
  }

  if (error) return <p role="alert" className="panel p-6 text-sm text-danger">{error}</p>
  if (!links) return <p role="status" className="panel p-6 text-sm text-muted">Carregando…</p>
  if (!links.length) return <p className="panel p-6 text-sm text-muted">Nenhum link ainda. Em Arquivos, escolha uma pasta e toque em Compartilhar.</p>
  return (
    <>
      <h1 className="sr-only">Links criados</h1>
      <ul className="panel divide-y divide-line">
        {links.map(link => {
          const expired = Date.parse(link.expiresAt) <= Date.now()
          return (
            <li key={link.slug} className="flex flex-wrap items-center gap-x-2 gap-y-1 p-4">
              <div className="min-w-0 flex-1 basis-64">
                <p className="break-all font-mono text-sm font-semibold">/{link.slug}</p>
                <p className="break-all text-sm text-muted">{link.prefix}</p>
                <p className="mt-1 text-xs text-muted">
                  <span className={expired ? 'font-semibold text-danger' : ''}>{expired ? 'Expirou' : 'Expira'} em {formatDate(link.expiresAt)}</span>
                  {' · '}{link.permissions.map(p => permissionLabels[p]).join(', ')}
                </p>
              </div>
              <div className="flex items-center">
                {expired
                  ? <button type="button" className="btn" onClick={() => setEditing(link)}>Renovar</button>
                  : <>
                      <CopyButton slug={link.slug} />
                      <a className="icon-btn" href={`/${link.slug}`} target="_blank" rel="noreferrer" aria-label={`Abrir ${link.slug}`} title="Abrir"><ExternalLink className="size-4.5" /></a>
                      <button type="button" className="icon-btn" aria-label={`Alterar ${link.slug}`} title="Alterar ou renovar" onClick={() => setEditing(link)}><Pencil className="size-4.5" /></button>
                    </>}
                <button type="button" className="icon-btn hover:text-danger" aria-label={`Excluir ${link.slug}`} title="Excluir link" onClick={() => { setDeleteError(''); setDeleting(link) }}><Trash2 className="size-4.5" /></button>
              </div>
            </li>
          )
        })}
      </ul>
      {editing && <LinkForm link={editing} path={editing.prefix} onClose={() => setEditing(null)} onSaved={load} />}
      {deleting && (
        <ConfirmModal title="Excluir link" action="Excluir link" error={deleteError} onConfirm={remove} onClose={() => setDeleting(null)}
          text={<>O endereço <strong className="text-ink">/{deleting.slug}</strong> para de funcionar e fica livre para outro link. Os arquivos continuam no bucket.</>} />
      )}
    </>
  )
}
