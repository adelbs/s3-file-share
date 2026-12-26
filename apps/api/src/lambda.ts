// Entrypoint AWS: API Gateway HTTP API (payload 2.0) → mesmo roteador do servidor local.
import { dispatch } from './router.ts'

interface HttpApiEvent {
  rawPath: string
  headers?: Record<string, string>
  queryStringParameters?: Record<string, string>
  body?: string
  isBase64Encoded?: boolean
  requestContext: { http: { method: string } }
}

export async function handler(event: HttpApiEvent) {
  return dispatch({
    method: event.requestContext.http.method,
    path: event.rawPath,
    headers: event.headers ?? {},
    query: event.queryStringParameters ?? {},
    rawBody: event.body == null ? null : event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf-8') : event.body,
  })
}
