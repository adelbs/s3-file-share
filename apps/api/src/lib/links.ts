// Links temporários: um arquivo por link (links/{slug}.json). O nome do arquivo garante que o slug é único.
// Link expirado continua guardado (pode ser renovado) e reserva o nome até ser excluído.
import { HttpError } from '../http.ts'
import { ConflictError, deleteKey, listKeys, readJson, updateJson, writeJsonIf } from './storage.ts'

export const PERMISSIONS = ['view', 'download', 'upload', 'delete'] as const
export type Permission = (typeof PERMISSIONS)[number]

export interface Link {
  slug: string
  /** Diretório compartilhado, sempre com barra final */
  prefix: string
  permissions: Permission[]
  /** Tamanho máximo por arquivo enviado */
  maxUploadMb: number
  createdAt: string
  expiresAt: string
}

export const MAX_HOURS = 30 * 24
/** Limite do S3 para um envio único */
export const MAX_UPLOAD_MB = 5 * 1024
export const DEFAULT_UPLOAD_MB = 1024

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/
const RESERVED = new Set(['admin', 'api', 'assets', 'dev-files', 'favicon', 'index', 'login', 'logout', 'robots', 'static'])

const linkKey = (slug: string) => `links/${slug}.json`

export function parseSlug(raw: unknown): string {
  const slug = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (!SLUG_RE.test(slug)) throw new HttpError(400, 'O link deve ter de 3 a 30 caracteres: letras sem acento, números e hífen.')
  if (RESERVED.has(slug)) throw new HttpError(409, 'Essa palavra é reservada pelo sistema.')
  return slug
}

export function parsePermissions(raw: unknown): Permission[] {
  if (!Array.isArray(raw)) throw new HttpError(400, 'Permissões inválidas')
  const set = new Set(raw)
  // Baixar e remover só fazem sentido vendo a lista
  if (set.has('download') || set.has('delete')) set.add('view')
  const valid = PERMISSIONS.filter(p => set.has(p))
  if (valid.length !== set.size) throw new HttpError(400, 'Permissões inválidas')
  if (!valid.length) throw new HttpError(400, 'Escolha ao menos uma permissão.')
  return valid
}

/** Validade contada a partir de agora: no máximo 30 dias, nunca "sem expiração" */
export function parseExpiry(raw: unknown): string {
  if (!Number.isInteger(raw) || (raw as number) < 1 || (raw as number) > MAX_HOURS) {
    throw new HttpError(400, 'A validade deve ser de 1 hora a 30 dias.')
  }
  return new Date(Date.now() + (raw as number) * 3_600_000).toISOString()
}

export function parseMaxUpload(raw: unknown): number {
  if (!Number.isInteger(raw) || (raw as number) < 1 || (raw as number) > MAX_UPLOAD_MB) {
    throw new HttpError(400, `O tamanho máximo por arquivo deve ser de 1 a ${MAX_UPLOAD_MB} MB.`)
  }
  return raw as number
}

export const isExpired = (link: Link) => Date.now() >= Date.parse(link.expiresAt)

/** Link como a tela recebe. `expired` é calculado na hora, nunca gravado. */
export const toView = (link: Link) => ({ ...link, expired: isExpired(link) })

export async function createLink(link: Link): Promise<void> {
  try {
    await writeJsonIf(linkKey(link.slug), link, null)
  } catch (e) {
    if (e instanceof ConflictError) throw new HttpError(409, 'Esse link já está em uso. Escolha outra palavra.')
    throw e
  }
}

export async function listLinks(): Promise<Link[]> {
  const links = await Promise.all((await listKeys('links/')).map(key => readJson<Link>(key)))
  return links.filter(l => l !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function updateLink(slug: string, changes: Partial<Pick<Link, 'permissions' | 'maxUploadMb' | 'expiresAt'>>): Promise<Link> {
  const link = await updateJson<Link, Link>(linkKey(slug), l => Object.assign(l, changes))
  if (!link) throw new HttpError(404, 'Link não encontrado')
  return link
}

/** Encerra antes do prazo. O endereço continua reservado, e o link pode ser renovado. */
export async function expireLink(slug: string): Promise<Link> {
  const link = await updateJson<Link, Link>(linkKey(slug), l => {
    if (!isExpired(l)) l.expiresAt = new Date().toISOString()
    return l
  })
  if (!link) throw new HttpError(404, 'Link não encontrado')
  return link
}

export const deleteLink = (slug: string) => deleteKey(linkKey(slug))

/** Link para uso de um visitante: existe, está no prazo e tem a permissão pedida */
export async function openLink(slug: string, permission?: Permission): Promise<Link> {
  const normalized = slug.toLowerCase()
  const link = SLUG_RE.test(normalized) ? await readJson<Link>(linkKey(normalized)) : null
  if (!link) throw new HttpError(404, 'Este link não existe.')
  if (isExpired(link)) throw new HttpError(410, 'Este link expirou.')
  if (permission && !link.permissions.includes(permission)) throw new HttpError(403, 'Este link não permite essa ação.')
  return link
}
