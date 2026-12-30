// Login sem senha: código de 6 dígitos por e-mail → JWT de 30 dias ligado a uma sessão.
// A resposta não depende do e-mail: pedir código devolve sempre o mesmo 200, e toda recusa, o mesmo 401.
import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { json, parseBody, type ApiEvent, type ApiResponse } from '../http.ts'
import { authenticate } from '../lib/auth.ts'
import { sendOtp } from '../lib/email.ts'
import { SESSION_TTL_MS, signToken } from '../lib/jwt.ts'
import { isAdmin, normalizeEmail, readUser, updateUser, type User } from '../lib/users.ts'

const OTP_TTL_MS = 10 * 60 * 1000
const RESEND_COOLDOWN_MS = 60 * 1000
const MAX_ATTEMPTS = 3
const LOCK_MS = 10 * 60 * 1000

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const isLocked = (u: User) => !!u.otpAttempts.lockedAt && Date.now() - Date.parse(u.otpAttempts.lockedAt) < LOCK_MS

/** Mais um erro. Os de mais de 10 minutos não contam: a tela não mostra quantas tentativas restam. */
function countFailure({ count, lastFailedAt }: User['otpAttempts']): User['otpAttempts'] {
  const recent = !!lastFailedAt && Date.now() - Date.parse(lastFailedAt) < LOCK_MS
  const now = new Date().toISOString()
  const total = (recent ? count : 0) + 1
  return { count: total, lastFailedAt: now, lockedAt: total >= MAX_ATTEMPTS ? now : null }
}

/** Só o tipo do erro: a mensagem pode conter o e-mail */
const logFailure = (action: string) => (e: unknown) => {
  console.error(`[login] falha ao ${action}:`, (e as Error).name)
  return null
}

// POST /auth/request-otp { email }
export async function requestOtp(event: ApiEvent): Promise<ApiResponse> {
  const email = normalizeEmail(parseBody(event).email)
  const sent = json(200, { message: 'Se o e-mail estiver cadastrado, o código foi enviado.' })
  if (email && isAdmin(email)) await issueCode(email).catch(logFailure('enviar o código'))
  return sent
}

async function issueCode(email: string): Promise<void> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const issued = await updateUser(email, u => {
    if (isLocked(u)) return false
    if (u.otp && Date.now() - Date.parse(u.otp.sentAt) < RESEND_COOLDOWN_MS) return false
    const now = Date.now()
    u.otp = { hash: sha256(code), sentAt: new Date(now).toISOString(), expiresAt: new Date(now + OTP_TTL_MS).toISOString() }
    return true
  })
  if (issued) await sendOtp(email, code)
}

// POST /auth/verify-otp { email, code } → { token, email }
export async function verifyOtp(event: ApiEvent): Promise<ApiResponse> {
  const body = parseBody(event)
  const email = normalizeEmail(body.email)
  const code = String(body.code ?? '').trim()
  const invalid = json(401, { message: 'Código inválido ou expirado. Depois de 3 erros, espere 10 minutos e peça outro código.' })
  if (!email || !isAdmin(email) || !/^\d{6}$/.test(code)) return invalid

  const sid = await openSession(email, code).catch(logFailure('conferir o código'))
  return sid ? json(200, { token: await signToken({ email, sid }), email }) : invalid
}

/** Id da sessão nova, ou null se o código for recusado */
async function openSession(email: string, code: string): Promise<string | null> {
  if (!(await readUser(email))) return null
  // Conferência e contagem na mesma gravação condicional: tentativas em paralelo não escapam do limite
  return updateUser(email, u => {
    if (isLocked(u) || !u.otp || Date.now() > Date.parse(u.otp.expiresAt)) return null
    if (!sameHash(u.otp.hash, sha256(code))) {
      u.otpAttempts = countFailure(u.otpAttempts)
      if (u.otpAttempts.lockedAt) u.otp = null
      return null
    }
    const sid = randomUUID()
    u.otp = null
    u.otpAttempts = { count: 0, lockedAt: null }
    u.sessions = u.sessions.filter(s => Date.now() - Date.parse(s.createdAt) < SESSION_TTL_MS)
    u.sessions.push({ id: sid, createdAt: new Date().toISOString() })
    return sid
  })
}

// POST /auth/logout
export async function logout(event: ApiEvent): Promise<ApiResponse> {
  const { email, sid } = await authenticate(event)
  await updateUser(email, u => { u.sessions = u.sessions.filter(s => s.id !== sid) })
  return json(200, { ok: true })
}
