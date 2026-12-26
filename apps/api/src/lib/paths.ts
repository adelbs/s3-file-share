// Caminhos dentro do bucket. Todo caminho vindo de fora passa por aqui antes de virar chave do S3.
import { HttpError } from '../http.ts'

const invalid = () => new HttpError(400, 'Caminho inválido')

function assertSegment(segment: string) {
  // eslint-disable-next-line no-control-regex
  if (!segment || segment === '.' || segment === '..' || /[\u0000-\u001f\u007f\\]/.test(segment)) throw invalid()
}

function segments(raw: unknown): string[] {
  if (typeof raw !== 'string') throw invalid()
  const parts = raw.split('/')
  parts.forEach(assertSegment)
  return parts
}

const checkSize = (key: string) => {
  if (Buffer.byteLength(key) > 1024) throw new HttpError(400, 'Caminho longo demais')
  return key
}

/** "" ou "a/b" (barra final opcional) → prefixo "" ou "a/b/" */
export function toPrefix(raw: unknown): string {
  if (raw === undefined || raw === null || raw === '') return ''
  if (typeof raw !== 'string') throw invalid()
  return checkSize(`${segments(raw.replace(/\/$/, '')).join('/')}/`)
}

/** "a/b.txt" → chave relativa de arquivo (nunca termina em barra) */
export const toFileKey = (raw: unknown): string => checkSize(segments(raw).join('/'))

/** Nome único, sem barras */
export function toName(raw: unknown): string {
  if (typeof raw !== 'string' || raw.includes('/')) throw invalid()
  assertSegment(raw)
  return raw
}

/** Junta a raiz (sempre definida pelo servidor) ao caminho já validado */
export const joinKey = (root: string, relative: string) => checkSize(root + relative)
