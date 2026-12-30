// Arquivos compartilhados. Em produção, o navegador fala direto com o S3 por URLs pré-assinadas de poucos minutos.
// Em dev (LOCAL_FILES_DIR), uma pasta local faz o papel do bucket e o dev-server atende as URLs em /dev-files.
import { S3Client, ListObjectsV2Command, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { mkdir, readdir, rm, rmdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { HttpError } from '../http.ts'

const URL_TTL_S = 5 * 60
const PAGE_SIZE = 500

export interface Listing {
  folders: string[]
  files: { name: string; size: number; modifiedAt: string }[]
  /** Presente quando há mais itens */
  cursor?: string
}

const localDir = () => process.env.LOCAL_FILES_DIR

let client: S3Client | null = null
const s3 = () => (client ??= new S3Client({
  region: process.env.FILES_BUCKET_REGION,
  // Sem isto o SDK assina o checksum de um corpo vazio e o S3 recusa o arquivo enviado pelo navegador
  requestChecksumCalculation: 'WHEN_REQUIRED',
}))
const Bucket = () => {
  const name = process.env.FILES_BUCKET
  if (!name) throw new Error('FILES_BUCKET não configurado')
  return name
}

const devUrl = (key: string, params: Record<string, string>) =>
  `/dev-files/${key.split('/').map(encodeURIComponent).join('/')}?${new URLSearchParams(params)}`

export async function list(prefix: string, cursor?: string): Promise<Listing> {
  const dir = localDir()
  if (dir) {
    const entries = await readdir(join(dir, prefix), { withFileTypes: true }).catch(() => [])
    const files = await Promise.all(entries.filter(e => e.isFile()).map(async e => {
      const info = await stat(join(dir, prefix, e.name))
      return { name: e.name, size: info.size, modifiedAt: info.mtime.toISOString() }
    }))
    return { folders: entries.filter(e => e.isDirectory()).map(e => e.name).sort(), files }
  }
  const res = await s3().send(new ListObjectsV2Command({
    Bucket: Bucket(), Prefix: prefix, Delimiter: '/', MaxKeys: PAGE_SIZE, ContinuationToken: cursor || undefined,
  })).catch(e => {
    if (cursor && (e as Error).name === 'InvalidArgument') throw new HttpError(400, 'Página inválida')
    throw e
  })
  return {
    folders: (res.CommonPrefixes ?? []).map(p => p.Prefix!.slice(prefix.length, -1)).filter(Boolean),
    // O objeto igual ao prefixo é só o marcador da pasta
    files: (res.Contents ?? []).filter(o => o.Key !== prefix)
      .map(o => ({ name: o.Key!.slice(prefix.length), size: o.Size ?? 0, modifiedAt: o.LastModified?.toISOString() ?? '' })),
    cursor: res.NextContinuationToken,
  }
}

export async function downloadUrl(key: string): Promise<string> {
  if (localDir()) return devUrl(key, {})
  const name = key.split('/').pop()!
  const encoded = encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return getSignedUrl(s3(), new GetObjectCommand({
    Bucket: Bucket(), Key: key,
    // Sempre como anexo: um HTML enviado por um visitante nunca abre no navegador
    ResponseContentDisposition: `attachment; filename*=UTF-8''${encoded}`,
  }), { expiresIn: URL_TTL_S })
}

/** O tamanho e o "não sobrescrever" vão na assinatura: o S3 recusa o envio se o navegador mudar qualquer um */
export async function uploadUrl(key: string, size: number): Promise<{ url: string; headers: Record<string, string> }> {
  const headers = { 'If-None-Match': '*' }
  if (localDir()) return { url: devUrl(key, { size: String(size) }), headers }
  const url = await getSignedUrl(s3(), new PutObjectCommand({
    Bucket: Bucket(), Key: key, ContentLength: size, IfNoneMatch: '*',
  }), { expiresIn: URL_TTL_S })
  return { url, headers }
}

export async function createFolder(prefix: string): Promise<void> {
  const dir = localDir()
  if (dir) return void (await mkdir(join(dir, prefix), { recursive: true }))
  await s3().send(new PutObjectCommand({ Bucket: Bucket(), Key: prefix, Body: '', ContentLength: 0 }))
}

/** Só pasta vazia. No S3, apaga apenas o marcador: um arquivo enviado nesse intervalo não se perde. */
export async function removeEmptyFolder(prefix: string): Promise<void> {
  const notEmpty = () => new HttpError(409, 'Esta pasta não está vazia.')
  const dir = localDir()
  if (dir) {
    // rmdir nunca apaga pasta com conteúdo
    return rmdir(join(dir, prefix)).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOTEMPTY' || e.code === 'EEXIST') throw notEmpty()
      if (e.code !== 'ENOENT') throw e
    })
  }
  const res = await s3().send(new ListObjectsV2Command({ Bucket: Bucket(), Prefix: prefix, MaxKeys: 2 }))
  if (res.Contents?.some(o => o.Key !== prefix)) throw notEmpty()
  await s3().send(new DeleteObjectCommand({ Bucket: Bucket(), Key: prefix }))
}

export async function removeFile(key: string): Promise<void> {
  const dir = localDir()
  if (dir) return rm(join(dir, key), { force: true })
  await s3().send(new DeleteObjectCommand({ Bucket: Bucket(), Key: key }))
}
