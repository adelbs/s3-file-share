// Rotas do administrador (o roteador exige login em todas).
import { HttpError, json, parseBody, type ApiEvent, type ApiResponse } from '../http.ts'
import * as files from '../lib/files.ts'
import {
  createLink, DEFAULT_UPLOAD_MB, deleteLink, expireLink, listLinks, MAX_UPLOAD_MB, parseExpiry, parseMaxUpload, parsePermissions, parseSlug, toView, updateLink, type Link,
} from '../lib/links.ts'
import { joinKey, toFileKey, toName, toPrefix, toSize } from '../lib/paths.ts'

// GET /admin/files?path=&cursor=
export const listFiles = async (event: ApiEvent): Promise<ApiResponse> =>
  json(200, await files.list(toPrefix(event.query.path), event.query.cursor))

// POST /admin/download { path }
export const download = async (event: ApiEvent): Promise<ApiResponse> =>
  json(200, { url: await files.downloadUrl(toFileKey(parseBody(event).path)) })

// POST /admin/upload { path, name, size } → { url, headers } para um PUT direto no S3.
// Nunca na raiz: links só apontam para diretórios, e o arquivo não poderia ser compartilhado.
export async function upload(event: ApiEvent): Promise<ApiResponse> {
  const body = parseBody(event)
  const prefix = toPrefix(body.path)
  if (!prefix) throw new HttpError(400, 'Escolha uma pasta: não é possível enviar arquivos para a raiz.')
  return json(200, await files.uploadUrl(joinKey(prefix, toName(body.name)), toSize(body.size, MAX_UPLOAD_MB)))
}

// POST /admin/folders { path, name }
export async function createFolder(event: ApiEvent): Promise<ApiResponse> {
  const body = parseBody(event)
  await files.createFolder(joinKey(toPrefix(body.path), `${toName(body.name)}/`))
  return json(201, { ok: true })
}

// POST /admin/delete { path } — só arquivos
export async function removeFile(event: ApiEvent): Promise<ApiResponse> {
  await files.removeFile(toFileKey(parseBody(event).path))
  return json(200, { ok: true })
}

// POST /admin/folders/delete { path } — só pasta vazia
export async function removeFolder(event: ApiEvent): Promise<ApiResponse> {
  const prefix = toPrefix(parseBody(event).path)
  if (!prefix) throw new HttpError(400, 'Escolha uma pasta.')
  await files.removeEmptyFolder(prefix)
  return json(200, { ok: true })
}

// GET /admin/links
export const list = async (): Promise<ApiResponse> => json(200, { links: (await listLinks()).map(toView) })

// POST /admin/links { slug, path, permissions, expiresInHours, maxUploadMb? }
export async function create(event: ApiEvent): Promise<ApiResponse> {
  const body = parseBody(event)
  const prefix = toPrefix(body.path)
  if (!prefix) throw new HttpError(400, 'Escolha um diretório: o bucket inteiro não pode ser compartilhado.')
  const link: Link = {
    slug: parseSlug(body.slug),
    prefix,
    permissions: parsePermissions(body.permissions),
    maxUploadMb: parseMaxUpload(body.maxUploadMb ?? DEFAULT_UPLOAD_MB),
    createdAt: new Date().toISOString(),
    expiresAt: parseExpiry(body.expiresInHours),
  }
  await createLink(link)
  return json(201, { link: toView(link) })
}

// PATCH /admin/links/:slug { permissions?, expiresInHours?, maxUploadMb? } — expiresInHours renova a partir de agora
export async function update(event: ApiEvent): Promise<ApiResponse> {
  const body = parseBody(event)
  const link = await updateLink(parseSlug(event.params.slug), {
    ...(body.permissions !== undefined && { permissions: parsePermissions(body.permissions) }),
    ...(body.maxUploadMb !== undefined && { maxUploadMb: parseMaxUpload(body.maxUploadMb) }),
    ...(body.expiresInHours !== undefined && { expiresAt: parseExpiry(body.expiresInHours) }),
  })
  return json(200, { link: toView(link) })
}

// POST /admin/links/:slug/expire
export const expire = async (event: ApiEvent): Promise<ApiResponse> =>
  json(200, { link: toView(await expireLink(parseSlug(event.params.slug))) })

// DELETE /admin/links/:slug — apaga só o link; os arquivos do diretório ficam
export async function remove(event: ApiEvent): Promise<ApiResponse> {
  await deleteLink(parseSlug(event.params.slug))
  return json(200, { ok: true })
}
