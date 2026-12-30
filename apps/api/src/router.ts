// Tabela única de rotas, usada pelo servidor local e pela Lambda. Tudo em /admin exige login.
import { HttpError, json, type ApiEvent, type ApiResponse, type Handler } from './http.ts'
import * as admin from './handlers/admin.ts'
import * as auth from './handlers/auth.ts'
import * as pub from './handlers/public.ts'
import { authenticate } from './lib/auth.ts'

const routes: [method: string, path: string, handler: Handler][] = [
  ['POST', '/auth/request-otp', auth.requestOtp],
  ['POST', '/auth/verify-otp', auth.verifyOtp],
  ['POST', '/auth/logout', auth.logout],

  ['GET', '/admin/files', admin.listFiles],
  ['POST', '/admin/download', admin.download],
  ['POST', '/admin/upload', admin.upload],
  ['POST', '/admin/delete', admin.removeFile],
  ['POST', '/admin/folders', admin.createFolder],
  ['POST', '/admin/folders/delete', admin.removeFolder],
  ['GET', '/admin/links', admin.list],
  ['POST', '/admin/links', admin.create],
  ['PATCH', '/admin/links/:slug', admin.update],
  ['POST', '/admin/links/:slug/expire', admin.expire],
  ['DELETE', '/admin/links/:slug', admin.remove],

  ['GET', '/public/:slug', pub.info],
  ['GET', '/public/:slug/files', pub.listFiles],
  ['POST', '/public/:slug/download', pub.download],
  ['POST', '/public/:slug/upload', pub.upload],
  ['POST', '/public/:slug/folders', pub.createFolder],
  ['POST', '/public/:slug/delete', pub.remove],
]

function match(method: string, path: string): { handler: Handler; params: Record<string, string> } | null {
  const url = path.split('/')
  for (const [m, pattern, handler] of routes) {
    const parts = pattern.split('/')
    if (m !== method || parts.length !== url.length) continue
    const params: Record<string, string> = {}
    if (parts.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = url[i]!), true) : p === url[i]))) return { handler, params }
  }
  return null
}

export async function dispatch(raw: Omit<ApiEvent, 'params'>): Promise<ApiResponse> {
  const path = raw.path.replace(/^\/api(?=\/)/, '')
  const found = match(raw.method, path)
  if (!found) return json(404, { message: 'Rota inexistente' })
  const headers = Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v]))
  const event: ApiEvent = { ...raw, path, headers, params: found.params }
  try {
    if (path.startsWith('/admin/')) await authenticate(event)
    return await found.handler(event)
  } catch (e) {
    if (e instanceof HttpError) return json(e.statusCode, { message: e.message })
    console.error(e)
    return json(500, { message: 'Erro interno' })
  }
}
