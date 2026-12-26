// Login sem senha: código de 6 dígitos por e-mail → JWT de 30 dias ligado a uma sessão.
// A resposta é a mesma para e-mail que não é administrador (não revela quem é).
import { createHash, randomInt, randomUUID } from 'node:crypto'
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
const isLocked = (u: User) => !!u.otpAttempts.lockedAt && Date.now() - Date.parse(u.otpAttempts.lockedAt) < LOCK_MS

// POST /auth/request-otp { email }
export async function requestOtp(event: ApiEvent): Promise<ApiResponse> {
  const email = normalizeEmail(parseBody(event).email)
  const sent = json(200, { message: 'Se o e-mail estiver cadastrado, o código foi enviado.' })
  if (!email || !isAdmin(email)) return sent

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const issued = await updateUser(email, u => {
    if (isLocked(u)) return false
    if (u.otp && Date.now() - Date.parse(u.otp.sentAt) < RESEND_COOLDOWN_MS) return false
    const now = Date.now()
    u.otp = { hash: sha256(code), sentAt: new Date(now).toISOString(), expiresAt: new Date(now + OTP_TTL_MS).toISOString() }
    return true
  })
  if (issued) await sendOtp(email, code)
  return sent
}

// POST /auth/verify-otp { email, code } → { token, email }
export async function verifyOtp(event: ApiEvent): Promise<ApiResponse> {
  const body = parseBody(event)
  const email = normalizeEmail(body.email)
  const code = String(body.code ?? '').trim()
  const invalid = json(401, { message: 'Código inválido ou expirado.' })
  if (!email || !isAdmin(email) || !/^\d{6}$/.test(code) || !(await readUser(email))) return invalid

  // Conferência e contagem na mesma gravação condicional: tentativas em paralelo não escapam do limite
  const result = await updateUser(email, (u): 'invalid' | 'locked' | { sid: string } => {
    if (isLocked(u)) return 'locked'
    if (u.otpAttempts.lockedAt) u.otpAttempts = { count: 0, lockedAt: null }
    if (!u.otp || Date.now() > Date.parse(u.otp.expiresAt)) return 'invalid'
    if (u.otp.hash !== sha256(code)) {
      u.otpAttempts.count++
      if (u.otpAttempts.count < MAX_ATTEMPTS) return 'invalid'
      u.otpAttempts.lockedAt = new Date().toISOString()
      u.otp = null
      return 'locked'
    }
    const sid = randomUUID()
    u.otp = null
    u.otpAttempts = { count: 0, lockedAt: null }
    u.sessions = u.sessions.filter(s => Date.now() - Date.parse(s.createdAt) < SESSION_TTL_MS)
    u.sessions.push({ id: sid, createdAt: new Date().toISOString() })
    return { sid }
  })
  if (result === 'locked') return json(429, { message: 'Muitas tentativas. Espere 10 minutos e peça um novo código.' })
  if (!result || result === 'invalid') return invalid
  return json(200, { token: await signToken({ email, sid: result.sid }), email })
}

// POST /auth/logout
export async function logout(event: ApiEvent): Promise<ApiResponse> {
  const { email, sid } = await authenticate(event)
  await updateUser(email, u => { u.sessions = u.sessions.filter(s => s.id !== sid) })
  return json(200, { ok: true })
}
