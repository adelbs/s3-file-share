// Dados do sistema (usuários e links) em JSON: arquivos locais em dev (LOCAL_DATA_DIR), S3 em produção (DATA_BUCKET).
// Toda escrita é condicional: por ETag na alteração, "só se não existir" na criação.
import { S3Client, GetObjectCommand, PutObjectCommand, ListObjectsV2Command, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'

const localDir = () => process.env.LOCAL_DATA_DIR

let client: S3Client | null = null
const s3 = () => (client ??= new S3Client({}))
const Bucket = () => {
  const name = process.env.DATA_BUCKET
  if (!name) throw new Error('DATA_BUCKET não configurado')
  return name
}

/** O arquivo mudou entre a leitura e a escrita, ou já existe na criação */
export class ConflictError extends Error {
  override name = 'ConflictError'
}

const isMissingFile = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'
const localEtag = (body: string) => createHash('sha256').update(body).digest('hex')

export async function readJsonVersioned<T>(key: string): Promise<{ data: T; etag: string } | null> {
  const dir = localDir()
  try {
    if (dir) {
      const body = await readFile(join(dir, key), 'utf-8')
      return { data: JSON.parse(body) as T, etag: localEtag(body) }
    }
    const res = await s3().send(new GetObjectCommand({ Bucket: Bucket(), Key: key }))
    return { data: JSON.parse(await res.Body!.transformToString()) as T, etag: res.ETag! }
  } catch (e) {
    if (isMissingFile(e) || (e as Error).name === 'NoSuchKey') return null
    throw e
  }
}

export const readJson = async <T>(key: string): Promise<T | null> => (await readJsonVersioned<T>(key))?.data ?? null

/** etag = só grava se o arquivo ainda for esse; null = só grava se o arquivo não existir */
export async function writeJsonIf(key: string, data: unknown, etag: string | null): Promise<void> {
  const body = JSON.stringify(data, null, 2)
  const dir = localDir()
  if (dir) {
    const path = join(dir, key)
    await mkdir(dirname(path), { recursive: true })
    if (etag === null) {
      try {
        await writeFile(path, body, { flag: 'wx' })
        return
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new ConflictError(key)
        throw e
      }
    }
    const current = await readJsonVersioned(key)
    if (current?.etag !== etag) throw new ConflictError(key)
    await writeFile(path, body)
    return
  }
  try {
    await s3().send(new PutObjectCommand({
      Bucket: Bucket(), Key: key, Body: body, ContentType: 'application/json',
      ...(etag === null ? { IfNoneMatch: '*' } : { IfMatch: etag }),
    }))
  } catch (e) {
    const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
    // 404: o arquivo foi excluído entre a leitura e a escrita condicional
    if (status === 412 || status === 409 || (etag !== null && status === 404)) throw new ConflictError(key)
    throw e
  }
}

export async function listKeys(prefix: string): Promise<string[]> {
  const dir = localDir()
  if (dir) {
    try {
      return (await readdir(join(dir, prefix))).map(name => prefix + name)
    } catch (e) {
      if (isMissingFile(e)) return []
      throw e
    }
  }
  const keys: string[] = []
  let token: string | undefined
  do {
    const res = await s3().send(new ListObjectsV2Command({ Bucket: Bucket(), Prefix: prefix, ContinuationToken: token }))
    keys.push(...(res.Contents ?? []).map(o => o.Key!))
    token = res.NextContinuationToken
  } while (token)
  return keys
}

export async function deleteKey(key: string): Promise<void> {
  const dir = localDir()
  if (dir) return rm(join(dir, key), { force: true })
  await s3().send(new DeleteObjectCommand({ Bucket: Bucket(), Key: key }))
}

const queues = new Map<string, Promise<unknown>>()

/** Serializa por chave dentro do processo; entre processos, quem protege é o ETag */
function withLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const current = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(task)
  queues.set(key, current)
  current.finally(() => { if (queues.get(key) === current) queues.delete(key) }).catch(() => {})
  return current
}

/**
 * Ler → alterar → gravar, repetindo em conflito. Sem o arquivo: usa init() ou devolve null.
 * mutate pode rodar mais de uma vez: não deve ter efeitos fora do objeto recebido.
 */
export function updateJson<T, R>(key: string, mutate: (data: T) => R, init?: () => T): Promise<R | null> {
  return withLock(key, async () => {
    for (let attempt = 1; ; attempt++) {
      const current = await readJsonVersioned<T>(key)
      if (!current && !init) return null
      const data = current?.data ?? init!()
      const result = mutate(data)
      try {
        await writeJsonIf(key, data, current?.etag ?? null)
        return result
      } catch (e) {
        if (!(e instanceof ConflictError) || attempt >= 5) throw e
        await new Promise(r => setTimeout(r, 20 * attempt + Math.random() * 30))
      }
    }
  })
}
