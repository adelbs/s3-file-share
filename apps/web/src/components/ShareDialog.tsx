import { useEffect, useState } from 'react'
import { api, type Link } from '../lib/api.ts'
import { CopyButton, LinkForm } from './LinkForm.tsx'
import { LinkInfo } from './LinkInfo.tsx'
import { Modal } from './Modal.tsx'

/** Compartilhar uma pasta: mostra os links que ela já tem ou, sem nenhum, vai direto ao formulário */
export function ShareDialog({ path, onClose }: { path: string; onClose(): void }) {
  const [links, setLinks] = useState<Link[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [creating, setCreating] = useState(false)
  const [renewing, setRenewing] = useState<Link | null>(null)

  const load = () => api<{ links: Link[] }>('GET', '/admin/links').then(
    r => setLinks(r.links.filter(l => l.prefix === `${path}/`).sort((a, b) => Number(a.expired) - Number(b.expired))),
    () => setFailed(true),
  )
  useEffect(() => { load() }, [])

  if (renewing) return <LinkForm link={renewing} path={path} onClose={() => setRenewing(null)} onSaved={load} />
  if (creating || failed || links?.length === 0) {
    return <LinkForm path={path} notice={failed ? 'Não foi possível conferir se esta pasta já tem links.' : undefined} onClose={onClose} />
  }
  return (
    <Modal title="Compartilhar pasta" onClose={onClose}>
      {!links ? <p role="status" className="text-sm text-muted">Carregando…</p> : (
        <>
          <p className="text-sm text-muted"><strong className="break-all text-ink">{path}</strong> já tem {links.length === 1 ? 'um link' : `${links.length} links`}.</p>
          <ul className="panel mt-4 divide-y divide-line">
            {links.map(link => (
              <LinkInfo key={link.slug} link={link}>
                {link.expired
                  ? <button type="button" className="btn" aria-label={`Renovar ${link.slug}`} onClick={() => setRenewing(link)}>Renovar</button>
                  : <CopyButton slug={link.slug} />}
              </LinkInfo>
            ))}
          </ul>
        </>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className="btn" onClick={onClose}>Fechar</button>
        {links && <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>Criar outro link</button>}
      </div>
    </Modal>
  )
}
