// Formato de requisição/resposta comum aos handlers — igual no servidor local e na Lambda.
export interface ApiEvent {
  method: string
  path: string
  headers: Record<string, string | undefined>
  params: Record<string, string>
  query: Record<string, string | undefined>
  rawBody: string | null
}

export interface ApiResponse {
  statusCode: number
  headers: Record<string, string>
  body: string
}

export type Handler = (event: ApiEvent) => Promise<ApiResponse>

export function json(statusCode: number, body: unknown): ApiResponse {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
  }
}

/** Erro com status HTTP — convertido em resposta pelo roteador */
export class HttpError extends Error {
  statusCode: number
  constructor(statusCode: number, message: string) {
    super(message)
    this.statusCode = statusCode
  }
}

export function parseBody(event: ApiEvent): Record<string, unknown> {
  if (!event.rawBody) return {}
  let data: unknown
  try {
    data = JSON.parse(event.rawBody)
  } catch {
    throw new HttpError(400, 'JSON inválido')
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new HttpError(400, 'JSON inválido')
  return data as Record<string, unknown>
}
