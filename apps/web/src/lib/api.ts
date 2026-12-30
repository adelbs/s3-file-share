// Acesso à API (mesma origem, /api). O token do administrador só vai nas rotas que precisam dele.
export type Permission = 'view' | 'download' | 'upload' | 'delete'

export interface Link {
  slug: string
  prefix: string
  permissions: Permission[]
  maxUploadMb: number
  createdAt: string
  expiresAt: string
  /** Calculado pelo servidor: o relógio deste aparelho pode estar errado */
  expired: boolean
}
export interface Listing {
  folders: string[]
  files: { name: string; size: number; modifiedAt: string }[]
  cursor?: string
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const TOKEN = 'token'
export const session = {
  get: () => localStorage.getItem(TOKEN),
  set: (token: string) => localStorage.setItem(TOKEN, token),
  clear: () => localStorage.removeItem(TOKEN),
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isPrivate = !path.startsWith('/public/')
  const token = isPrivate ? session.get() : null
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Sem conexão. Verifique a internet e tente de novo.', 0)
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 401 && token) {
    session.clear()
    location.assign('/admin')
  }
  if (!res.ok) throw new ApiError(data.message ?? 'Algo deu errado. Tente de novo.', res.status)
  return data as T
}

export const listUrl = (base: string, path: string, cursor?: string) =>
  `${base}/files?${new URLSearchParams({ path, ...(cursor && { cursor }) })}`

/** PUT direto no S3 (XMLHttpRequest porque fetch não informa o progresso do envio) */
export function putFile(url: string, headers: Record<string, string>, file: File, onProgress: (ratio: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve()
      else reject(new Error(xhr.status === 412 ? 'Já existe um arquivo com esse nome.' : 'O envio foi recusado.'))
    }
    xhr.onerror = () => reject(new Error('O envio falhou. Verifique a conexão.'))
    xhr.send(file)
  })
}

export function startDownload(url: string) {
  const a = document.createElement('a')
  a.href = url
  a.click()
}
