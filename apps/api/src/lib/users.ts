// Administradores: só os e-mails de ADMIN_EMAILS entram. O arquivo de cada um guarda o código pendente e as sessões.
import { readJson, updateJson } from './storage.ts'

export interface Session {
  id: string
  createdAt: string
}

export interface User {
  email: string
  /** Código de acesso pendente — só o hash é guardado */
  otp: { hash: string; expiresAt: string; sentAt: string } | null
  otpAttempts: { count: number; lastFailedAt?: string; lockedAt: string | null }
  sessions: Session[]
}

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/

/** O e-mail vira parte do caminho do arquivo: null se tiver qualquer coisa fora do comum */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  return email.length <= 254 && !email.includes('..') && EMAIL_RE.test(email) ? email : null
}

export const isAdmin = (email: string) =>
  (process.env.ADMIN_EMAILS ?? '').split(',').some(e => normalizeEmail(e) === email)

const userKey = (email: string) => `users/${email}.json`

export const readUser = (email: string) => readJson<User>(userKey(email))

export const updateUser = <R>(email: string, mutate: (user: User) => R) =>
  updateJson<User, R>(userKey(email), mutate, () => ({
    email, otp: null, otpAttempts: { count: 0, lockedAt: null }, sessions: [],
  }))
