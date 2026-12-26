// Rotas de quem tem o link. O visitante só informa caminhos relativos: a raiz vem sempre do link salvo,
// e prazo e permissão são conferidos a cada chamada.
import { HttpError, json, parseBody, type ApiEvent, type ApiResponse } from '../http.ts'
import * as files from '../lib/files.ts'
import { openLink } from '../lib/links.ts'
import { joinKey, toFileKey, toName, toPrefix } from '../lib/paths.ts'

// GET /public/:slug — nunca devolve o caminho completo no bucket, só o nome do diretório
export async function info(event: ApiEvent): Promise<ApiResponse> {
  const link = await openLink(event.params.slug!)
  return json(200, {
    name: link.prefix.split('/').at(-2),
    permissions: link.permissions,
    maxUploadMb: link.maxUploadMb,
    expiresAt: link.expiresAt,
  })
}

// GET /public/:slug/files?path=&cursor=
export async function listFiles(event: ApiEvent): Promise<ApiResponse> {
  const link = await openLink(event.params.slug!, 'view')
  return json(200, await files.list(joinKey(link.prefix, toPrefix(event.query.path)), event.query.cursor))
}

// POST /public/:slug/download { path }
export async function download(event: ApiEvent): Promise<ApiResponse> {
  const link = await openLink(event.params.slug!, 'download')
  return json(200, { url: await files.downloadUrl(joinKey(link.prefix, toFileKey(parseBody(event).path))) })
}

// POST /public/:slug/upload { path, name, size } → { url, headers } para um PUT direto no S3
export async function upload(event: ApiEvent): Promise<ApiResponse> {
  const link = await openLink(event.params.slug!, 'upload')
  const body = parseBody(event)
  const size = body.size
  if (!Number.isInteger(size) || (size as number) < 0) throw new HttpError(400, 'Tamanho inválido')
  if ((size as number) > link.maxUploadMb * 1024 * 1024) throw new HttpError(413, `O arquivo passa do limite de ${link.maxUploadMb} MB.`)
  const key = joinKey(link.prefix, toPrefix(body.path) + toName(body.name))
  return json(200, await files.uploadUrl(key, size as number))
}

// POST /public/:slug/folders { path, name }
export async function createFolder(event: ApiEvent): Promise<ApiResponse> {
  const link = await openLink(event.params.slug!, 'upload')
  const body = parseBody(event)
  await files.createFolder(joinKey(link.prefix, `${toPrefix(body.path)}${toName(body.name)}/`))
  return json(201, { ok: true })
}

// POST /public/:slug/delete { path } — só arquivos
export async function remove(event: ApiEvent): Promise<ApiResponse> {
  const link = await openLink(event.params.slug!, 'delete')
  await files.removeFile(joinKey(link.prefix, toFileKey(parseBody(event).path)))
  return json(200, { ok: true })
}
