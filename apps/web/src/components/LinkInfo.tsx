import type { ReactNode } from 'react'
import type { Link } from '../lib/api.ts'
import { formatDate, permissionLabels } from '../lib/format.ts'

/** Uma linha da relação de links: endereço, validade e permissões, com as ações à direita */
export function LinkInfo({ link, showPath = false, children }: { link: Link; showPath?: boolean; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 p-4">
      <div className="min-w-0 flex-1 basis-52">
        <p className={`flex flex-wrap items-center gap-2 text-sm font-semibold ${link.expired ? 'text-muted' : ''}`}>
          <span className="min-w-0 break-all font-mono">/{link.slug}</span>
          {link.expired && <span className="rounded-full border border-danger px-2 py-0.5 text-xs text-danger">Expirado</span>}
        </p>
        {showPath && <p className="break-all text-sm text-muted">{link.prefix}</p>}
        <p className="mt-1 text-xs text-muted">
          {link.expired ? 'Expirou' : 'Expira'} em {formatDate(link.expiresAt)}{' · '}{link.permissions.map(p => permissionLabels[p]).join(', ')}
        </p>
      </div>
      <div className="flex items-center">{children}</div>
    </li>
  )
}
