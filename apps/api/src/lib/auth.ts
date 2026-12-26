import { HttpError, type ApiEvent } from '../http.ts'
import { SESSION_TTL_MS, verifyToken } from './jwt.ts'
import { isAdmin, readUser } from './users.ts'

/** JWT válido + e-mail ainda administrador + sessão ainda aberta */
export async function authenticate(event: ApiEvent): Promise<{ email: string; sid: string }> {
  const raw = (event.headers['authorization'] ?? '').replace(/^Bearer\s+/i, '')
  if (!raw) throw new HttpError(401, 'Não autenticado')
  const token = await verifyToken(raw).catch(() => { throw new HttpError(401, 'Sessão inválida') })
  const user = isAdmin(token.email) ? await readUser(token.email) : null
  const session = user?.sessions.find(s => s.id === token.sid)
  if (!session || Date.now() - Date.parse(session.createdAt) > SESSION_TTL_MS) throw new HttpError(401, 'Sessão encerrada')
  return token
}
