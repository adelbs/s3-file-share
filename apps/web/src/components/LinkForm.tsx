import { useState, type FormEvent } from 'react'
import { Check, Copy, Shuffle } from 'lucide-react'
import { api, type Link, type Permission } from '../lib/api.ts'
import { formatDate, permissionLabels } from '../lib/format.ts'
import { isEasyToGuess, randomSlug } from '../lib/slug.ts'
import { Modal } from './Modal.tsx'

const MAX_HOURS = 720
const linkUrl = (slug: string) => `${location.origin}/${slug}`

export function CopyButton({ slug, label }: { slug: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    await navigator.clipboard.writeText(linkUrl(slug))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button type="button" className={label ? 'btn btn-primary' : 'icon-btn'} aria-label={label ? undefined : `Copiar link ${slug}`} title="Copiar link" onClick={copy}>
      {copied ? <Check className="size-4.5" /> : <Copy className="size-4.5" />}{label && (copied ? 'Copiado' : label)}
    </button>
  )
}

/** Criar (path) ou alterar/renovar (link) */
export function LinkForm({ path, link, notice, onClose, onSaved }: { path: string; link?: Link; notice?: string; onClose(): void; onSaved?(): void }) {
  const [drawn, setDrawn] = useState(randomSlug)
  const [slug, setSlug] = useState(link?.slug ?? drawn)
  const [permissions, setPermissions] = useState<Set<Permission>>(new Set(link?.permissions ?? ['view', 'download']))
  const [amount, setAmount] = useState('7')
  const [unit, setUnit] = useState<'d' | 'h'>('d')
  const [renew, setRenew] = useState(!link || link.expired)
  const [maxUploadMb, setMaxUploadMb] = useState(String(link?.maxUploadMb ?? 1024))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<Link | null>(null)

  const needsView = permissions.has('download') || permissions.has('delete')
  function toggle(p: Permission) {
    const next = new Set(permissions)
    if (!next.delete(p)) next.add(p)
    if (next.has('download') || next.has('delete')) next.add('view')
    setPermissions(next)
  }

  function draw() {
    const next = randomSlug()
    setDrawn(next)
    setSlug(next)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const body = {
      permissions: [...permissions],
      maxUploadMb: Number(maxUploadMb),
      ...(renew && { expiresInHours: Number(amount) * (unit === 'd' ? 24 : 1) }),
    }
    try {
      const res = link
        ? await api<{ link: Link }>('PATCH', `/admin/links/${link.slug}`, body)
        : await api<{ link: Link }>('POST', '/admin/links', { ...body, slug, path })
      onSaved?.()
      if (link) onClose()
      else setSaved(res.link)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (saved) {
    return (
      <Modal title="Link criado" onClose={onClose}>
        <p className="break-all rounded-lg bg-accent-soft p-3 font-mono text-sm">{linkUrl(saved.slug)}</p>
        <p className="mt-3 text-sm text-muted">Dá acesso a <strong className="break-all text-ink">{saved.prefix}</strong> até {formatDate(saved.expiresAt)}.</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Fechar</button>
          <CopyButton slug={saved.slug} label="Copiar link" />
        </div>
      </Modal>
    )
  }

  return (
    <Modal title={link ? `Alterar /${link.slug}` : 'Criar link'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        {notice && <p role="status" className="text-sm text-danger">{notice}</p>}
        <p className="text-sm text-muted">Diretório: <strong className="break-all text-ink">{path}</strong></p>
        {!link && (
          <div>
            <label htmlFor="slug" className="label">Endereço do link</label>
            <div className="flex gap-2">
              <input id="slug" className="field font-mono" required minLength={3} maxLength={30} autoCapitalize="none" autoComplete="off" spellCheck={false}
                aria-describedby="slug-help" value={slug} onChange={e => setSlug(e.target.value.toLowerCase())} />
              <button type="button" className="btn" onClick={draw}><Shuffle className="size-4" /> Sortear</button>
            </div>
            <p id="slug-help" className="mt-1.5 break-all text-xs text-muted">{location.host}/{slug || '…'}</p>
            <p role="status" className="text-xs text-danger">{slug && slug !== drawn && isEasyToGuess(slug) ? 'Fácil de adivinhar. Para conteúdo sensível, use Sortear.' : ''}</p>
          </div>
        )}
        <fieldset>
          <legend className="label">Quem tiver o link pode</legend>
          <div className="grid grid-cols-2 gap-x-4">
            {(Object.keys(permissionLabels) as Permission[]).map(p => (
              <label key={p} className="flex min-h-10 items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-accent" checked={permissions.has(p)} disabled={p === 'view' && needsView} onChange={() => toggle(p)} />
                {permissionLabels[p]}
              </label>
            ))}
          </div>
        </fieldset>
        {permissions.has('upload') && (
          <div>
            <label htmlFor="max" className="label">Tamanho máximo por arquivo (MB)</label>
            <input id="max" type="number" className="field" required min={1} max={5120} value={maxUploadMb} onChange={e => setMaxUploadMb(e.target.value)} />
          </div>
        )}
        {link && (
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-accent" checked={renew} onChange={e => setRenew(e.target.checked)} />
            Renovar a validade (hoje: {formatDate(link.expiresAt)})
          </label>
        )}
        {renew && (
          <div>
            <label htmlFor="amount" className="label">Expira em (até 30 dias)</label>
            <div className="flex gap-2">
              <input id="amount" type="number" className="field" required min={1} max={unit === 'd' ? MAX_HOURS / 24 : MAX_HOURS} value={amount} onChange={e => setAmount(e.target.value)} />
              <select aria-label="Unidade" className="field" value={unit} onChange={e => setUnit(e.target.value as 'd' | 'h')}>
                <option value="d">dias</option>
                <option value="h">horas</option>
              </select>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={saving || !permissions.size}>{link ? 'Salvar' : 'Criar link'}</button>
        </div>
      </form>
    </Modal>
  )
}
