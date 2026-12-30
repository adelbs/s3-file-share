import { mkdtemp, mkdir, readdir, writeFile, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { S3Client } from '@aws-sdk/client-s3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dispatch } from '../src/router.ts'

const ADMIN = 'admin@example.com'
let filesDir: string
let token = ''
let lastCode = ''

async function call(method: string, path: string, body?: unknown, auth = token) {
  const [pathname, search] = path.split('?')
  const res = await dispatch({
    method,
    path: `/api${pathname}`,
    headers: auth ? { Authorization: `Bearer ${auth}` } : {},
    query: Object.fromEntries(new URLSearchParams(search)),
    rawBody: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.statusCode, body: JSON.parse(res.body) }
}
const visitor = (method: string, path: string, body?: unknown) => call(method, path, body, '')

async function login() {
  await visitor('POST', '/auth/request-otp', { email: ADMIN })
  return visitor('POST', '/auth/verify-otp', { email: ADMIN, code: lastCode })
}
const wrongCode = () => String((Number(lastCode) + 1) % 1_000_000).padStart(6, '0')

const newLink = (extra: object = {}) =>
  call('POST', '/admin/links', { slug: 'fotos', path: 'fotos', permissions: ['download'], expiresInHours: 24, ...extra })

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sfs-'))
  filesDir = join(dir, 'files')
  vi.stubEnv('LOCAL_DATA_DIR', join(dir, 'system'))
  vi.stubEnv('LOCAL_FILES_DIR', filesDir)
  vi.stubEnv('JWT_LOCAL_SECRET', 'x'.repeat(40))
  vi.stubEnv('ADMIN_EMAILS', `outra@example.com, ${ADMIN}`)
  vi.spyOn(console, 'log').mockImplementation((msg: string) => { lastCode = /Código: (\d{6})/.exec(msg)?.[1] ?? lastCode })
  for (const path of ['fotos/a.txt', 'fotos/sub/b.txt', 'fotos-privadas/c.txt', 'segredo.txt']) {
    await mkdir(dirname(join(filesDir, path)), { recursive: true })
    await writeFile(join(filesDir, path), 'oi')
  }
  lastCode = ''
  token = (await login()).body.token
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('login', () => {
  it('exige login em todas as rotas do administrador', async () => {
    for (const [m, p] of [['GET', '/admin/files'], ['POST', '/admin/download'], ['POST', '/admin/upload'], ['POST', '/admin/folders'], ['POST', '/admin/delete'], ['POST', '/admin/folders/delete'], ['GET', '/admin/links'], ['POST', '/admin/links'], ['PATCH', '/admin/links/x'], ['POST', '/admin/links/x/expire'], ['DELETE', '/admin/links/x']]) {
      expect((await visitor(m!, p!)).status).toBe(401)
    }
    expect((await call('GET', '/admin/links')).status).toBe(200)
  })

  it('não envia código nem revela quando o e-mail não é administrador', async () => {
    lastCode = ''
    const other = await visitor('POST', '/auth/request-otp', { email: 'x@example.com' })
    expect(lastCode).toBe('')
    expect(other).toEqual(await visitor('POST', '/auth/request-otp', { email: ADMIN }))
  })

  it('usa cada código uma única vez', async () => {
    expect((await visitor('POST', '/auth/verify-otp', { email: ADMIN, code: lastCode })).status).toBe(401)
  })

  it('bloqueia após 3 erros, mesmo em paralelo e com o código certo depois', async () => {
    await visitor('POST', '/auth/request-otp', { email: ADMIN })
    const tries = await Promise.all([1, 2, 3, 4].map(() => visitor('POST', '/auth/verify-otp', { email: ADMIN, code: wrongCode() })))
    expect(tries.map(t => t.status)).toEqual([401, 401, 401, 401])
    expect((await visitor('POST', '/auth/verify-otp', { email: ADMIN, code: lastCode })).status).toBe(401)
    vi.useFakeTimers({ now: Date.now() + 10 * 60_000 + 1, toFake: ['Date'] })
    expect((await login()).status).toBe(200)
  })

  it('aceita o código certo depois de 2 erros', async () => {
    await visitor('POST', '/auth/request-otp', { email: ADMIN })
    for (let i = 0; i < 2; i++) await visitor('POST', '/auth/verify-otp', { email: ADMIN, code: wrongCode() })
    expect((await visitor('POST', '/auth/verify-otp', { email: ADMIN, code: lastCode })).status).toBe(200)
  })

  it('não conta erros com mais de 10 minutos', async () => {
    await visitor('POST', '/auth/request-otp', { email: ADMIN })
    for (let i = 0; i < 2; i++) await visitor('POST', '/auth/verify-otp', { email: ADMIN, code: wrongCode() })
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ['Date'] })
    await visitor('POST', '/auth/request-otp', { email: ADMIN })
    await visitor('POST', '/auth/verify-otp', { email: ADMIN, code: wrongCode() })
    expect((await visitor('POST', '/auth/verify-otp', { email: ADMIN, code: lastCode })).status).toBe(200)
  })

  it('responde do mesmo jeito para qualquer e-mail', async () => {
    const attempt = async (email: string) => {
      const responses = [await visitor('POST', '/auth/request-otp', { email })]
      for (const code of [wrongCode(), wrongCode(), wrongCode(), wrongCode(), lastCode, 'abc', undefined]) {
        responses.push(await visitor('POST', '/auth/verify-otp', { email, code }))
      }
      responses.push(await visitor('POST', '/auth/request-otp', { email }))
      return responses
    }
    const admin = await attempt(ADMIN)
    expect(admin.map(r => r.status)).toEqual([200, 401, 401, 401, 401, 401, 401, 401, 200])
    expect(await attempt('x@example.com')).toEqual(admin)
  })

  it('mantém a resposta quando o envio ou a gravação falha, sem o e-mail no log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const other = await visitor('POST', '/auth/request-otp', { email: 'x@example.com' })
    const refused = await visitor('POST', '/auth/verify-otp', { email: 'x@example.com', code: '123456' })
    vi.spyOn(console, 'log').mockImplementation(() => { throw new Error(`recusado: ${ADMIN}`) })
    expect(await visitor('POST', '/auth/request-otp', { email: ADMIN })).toEqual(other)
    // Um arquivo no lugar da pasta de dados: toda leitura e escrita falha
    vi.stubEnv('LOCAL_DATA_DIR', join(filesDir, 'segredo.txt'))
    expect(await visitor('POST', '/auth/request-otp', { email: ADMIN })).toEqual(other)
    expect(await visitor('POST', '/auth/verify-otp', { email: ADMIN, code: '123456' })).toEqual(refused)
    expect(log).toHaveBeenCalledTimes(3)
    expect(JSON.stringify(log.mock.calls)).not.toContain(ADMIN)
  })

  it('recusa código vencido', async () => {
    await visitor('POST', '/auth/request-otp', { email: ADMIN })
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ['Date'] })
    expect((await visitor('POST', '/auth/verify-otp', { email: ADMIN, code: lastCode })).status).toBe(401)
  })

  it('encerra a sessão ao sair e quando o e-mail deixa de ser administrador', async () => {
    vi.stubEnv('ADMIN_EMAILS', 'outra@example.com')
    expect((await call('GET', '/admin/links')).status).toBe(401)
    vi.stubEnv('ADMIN_EMAILS', ADMIN)
    expect((await call('POST', '/auth/logout')).status).toBe(200)
    expect((await call('GET', '/admin/links')).status).toBe(401)
  })
})

describe('arquivos do administrador', () => {
  it('envia para qualquer pasta, menos a raiz, e cria pastas', async () => {
    expect((await call('POST', '/admin/upload', { path: 'fotos/sub', name: 'n.txt', size: 2 })).body.url).toMatch(/^\/dev-files\/fotos\/sub\/n\.txt\?/)
    for (const path of ['', undefined, null]) expect((await call('POST', '/admin/upload', { path, name: 'n.txt', size: 2 })).status).toBe(400)
    expect((await call('POST', '/admin/folders', { path: '', name: 'nova' })).status).toBe(201)
    expect((await call('GET', '/admin/files')).body.folders).toContain('nova')
  })

  it('recusa nomes inválidos e arquivos acima de 5 GB', async () => {
    for (const name of ['', '..', 'a/b', undefined]) {
      expect((await call('POST', '/admin/upload', { path: 'fotos', name, size: 1 })).status).toBe(400)
      expect((await call('POST', '/admin/folders', { name })).status).toBe(400)
    }
    expect((await call('POST', '/admin/upload', { path: 'fotos', name: 'n', size: 5 * 1024 ** 3 })).status).toBe(200)
    expect((await call('POST', '/admin/upload', { path: 'fotos', name: 'n', size: 5 * 1024 ** 3 + 1 })).status).toBe(413)
  })
})

describe('remoção pelo administrador', () => {
  it('remove arquivos em pastas e na raiz', async () => {
    for (const path of ['fotos/a.txt', 'segredo.txt']) {
      expect((await call('POST', '/admin/delete', { path })).status).toBe(200)
      await expect(access(join(filesDir, path))).rejects.toThrow()
    }
    expect(await readdir(join(filesDir, 'fotos'))).toEqual(['sub'])
  })

  it('remove só pastas vazias', async () => {
    await call('POST', '/admin/folders', { path: 'fotos', name: 'nova' })
    expect((await call('POST', '/admin/folders/delete', { path: 'fotos/nova' })).status).toBe(200)
    await mkdir(join(filesDir, 'com-subpasta/vazia'), { recursive: true })
    for (const path of ['fotos', 'fotos/sub', 'com-subpasta']) expect((await call('POST', '/admin/folders/delete', { path })).status, path).toBe(409)
    expect((await readdir(filesDir, { recursive: true })).sort()).toEqual(['com-subpasta', 'com-subpasta/vazia', 'fotos', 'fotos-privadas', 'fotos-privadas/c.txt', 'fotos/a.txt', 'fotos/sub', 'fotos/sub/b.txt', 'segredo.txt'])
  })

  it('recusa a raiz e caminhos inválidos', async () => {
    for (const path of ['', undefined, '/', '..', 'fotos/..', '../system']) {
      expect((await call('POST', '/admin/folders/delete', { path })).status, path).toBe(400)
      expect((await call('POST', '/admin/delete', { path })).status, path).toBe(400)
    }
  })
})

describe('links', () => {
  it('não aceita palavra em uso, nem com maiúsculas, nem ao mesmo tempo', async () => {
    const both = await Promise.all([newLink(), newLink({ slug: 'FOTOS' })])
    expect(both.map(r => r.status).sort()).toEqual([201, 409])
  })

  it('não aceita palavras reservadas nem inválidas', async () => {
    expect((await newLink({ slug: 'admin' })).status).toBe(409)
    for (const slug of ['ab', 'a/b', '../x', 'com espaço', 'ação', '-abc', 'x'.repeat(31), undefined]) {
      expect((await newLink({ slug })).status).toBe(400)
    }
  })

  it('exige validade entre 1 hora e 30 dias', async () => {
    for (const expiresInHours of [undefined, null, 0, -1, 721, 1.5, '24', Infinity]) expect((await newLink({ expiresInHours })).status).toBe(400)
    expect((await newLink({ expiresInHours: 720 })).status).toBe(201)
  })

  it('não compartilha o bucket inteiro', async () => {
    for (const path of ['', undefined, '/', '..', 'fotos/..']) expect((await newLink({ path })).status).toBe(400)
  })

  it('expira, continua reservando o nome e pode ser renovado', async () => {
    await newLink()
    expect((await visitor('GET', '/public/fotos')).status).toBe(200)
    vi.useFakeTimers({ now: Date.now() + 25 * 3_600_000, toFake: ['Date'] })
    for (const [m, p] of [['GET', ''], ['GET', '/files'], ['POST', '/download']]) expect((await visitor(m!, `/public/fotos${p}`, m === 'POST' ? { path: 'a.txt' } : undefined)).status).toBe(410)
    expect((await newLink()).status).toBe(409)
    expect((await call('PATCH', '/admin/links/fotos', { expiresInHours: 721 })).status).toBe(400)
    expect((await call('PATCH', '/admin/links/fotos', { expiresInHours: 1 })).status).toBe(200)
    expect((await visitor('GET', '/public/fotos')).status).toBe(200)
  })

  it('pode ser expirado antes do prazo, sem liberar o nome, e renovado depois', async () => {
    await newLink()
    const links = async () => (await call('GET', '/admin/links')).body.links
    expect((await links())[0].expired).toBe(false)
    const { status, body } = await call('POST', '/admin/links/fotos/expire')
    expect([status, body.link.expired]).toEqual([200, true])
    expect(await links()).toEqual([body.link])
    expect((await visitor('GET', '/public/fotos')).status).toBe(410)
    expect((await newLink()).status).toBe(409)
    vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ['Date'] })
    expect((await call('POST', '/admin/links/fotos/expire')).body.link.expiresAt).toBe(body.link.expiresAt)
    expect((await call('PATCH', '/admin/links/fotos', { expiresInHours: 1 })).body.link.expired).toBe(false)
    expect((await visitor('GET', '/public/fotos')).status).toBe(200)
    expect((await call('POST', '/admin/links/outro/expire')).status).toBe(404)
  })

  it('libera o nome ao excluir, sem apagar arquivos', async () => {
    await newLink()
    expect((await call('DELETE', '/admin/links/fotos')).status).toBe(200)
    expect((await visitor('GET', '/public/fotos')).status).toBe(404)
    expect(await readdir(join(filesDir, 'fotos'))).toContain('a.txt')
    expect((await newLink()).status).toBe(201)
  })
})

describe('acesso pelo link', () => {
  it('mostra só o diretório do link', async () => {
    await newLink()
    const root = await visitor('GET', '/public/fotos/files')
    expect(root.body.folders).toEqual(['sub'])
    expect(root.body.files.map((f: { name: string }) => f.name)).toEqual(['a.txt'])
    expect((await visitor('GET', '/public/fotos/files?path=sub')).body.files[0].name).toBe('b.txt')
  })

  it('não revela o caminho completo no bucket', async () => {
    await newLink({ path: 'fotos/sub' })
    const info = await visitor('GET', '/public/fotos')
    expect(info.body.name).toBe('sub')
    expect(JSON.stringify(info.body)).not.toContain('fotos/')
  })

  it('recusa qualquer tentativa de sair do diretório', async () => {
    await newLink({ permissions: ['view', 'download', 'upload', 'delete'] })
    for (const path of ['..', '../segredo.txt', 'sub/../../segredo.txt', '/segredo.txt', './a.txt', 'a\\..\\b', 'sub//b.txt', 'x\u0000']) {
      expect((await visitor('GET', `/public/fotos/files?path=${encodeURIComponent(path)}`)).status, path).toBe(400)
      expect((await visitor('POST', '/public/fotos/download', { path })).status, path).toBe(400)
      expect((await visitor('POST', '/public/fotos/delete', { path })).status, path).toBe(400)
      expect((await visitor('POST', '/public/fotos/upload', { path, name: 'n', size: 1 })).status, path).toBe(400)
      expect((await visitor('POST', '/public/fotos/folders', { name: path })).status, path).toBe(400)
    }
    await access(join(filesDir, 'segredo.txt'))
  })

  it.each([
    [['view'], { files: 200, download: 403, upload: 403, folders: 403, delete: 403 }],
    [['download'], { files: 200, download: 200, upload: 403, folders: 403, delete: 403 }],
    [['upload'], { files: 403, download: 403, upload: 200, folders: 201, delete: 403 }],
    [['delete'], { files: 200, download: 403, upload: 403, folders: 403, delete: 200 }],
  ])('respeita as permissões %j', async (permissions, expected) => {
    await newLink({ permissions })
    expect((await visitor('GET', '/public/fotos/files')).status).toBe(expected.files)
    expect((await visitor('POST', '/public/fotos/download', { path: 'a.txt' })).status).toBe(expected.download)
    expect((await visitor('POST', '/public/fotos/upload', { path: 'sub', name: 'n.txt', size: 2 })).status).toBe(expected.upload)
    expect((await visitor('POST', '/public/fotos/folders', { name: 'nova' })).status).toBe(expected.folders)
    expect((await visitor('POST', '/public/fotos/delete', { path: 'a.txt' })).status).toBe(expected.delete)
  })

  it('envia para a raiz do link', async () => {
    await newLink({ permissions: ['upload'] })
    for (const path of ['', undefined]) {
      expect((await visitor('POST', '/public/fotos/upload', { path, name: 'n.txt', size: 2 })).body.url).toMatch(/^\/dev-files\/fotos\/n\.txt\?/)
    }
  })

  it('limita o tamanho do envio', async () => {
    await newLink({ permissions: ['upload'], maxUploadMb: 1 })
    expect((await visitor('POST', '/public/fotos/upload', { name: 'n', size: 1024 * 1024 })).status).toBe(200)
    expect((await visitor('POST', '/public/fotos/upload', { name: 'n', size: 1024 * 1024 + 1 })).status).toBe(413)
  })
})

describe('URLs assinadas do S3', () => {
  beforeEach(() => {
    vi.stubEnv('LOCAL_FILES_DIR', '')
    vi.stubEnv('FILES_BUCKET', 'meu-bucket')
    vi.stubEnv('FILES_BUCKET_REGION', 'us-east-1')
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'teste')
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'teste')
  })

  it('prende tamanho e "não sobrescrever" na assinatura do envio', async () => {
    await newLink({ permissions: ['upload'] })
    const { body } = await visitor('POST', '/public/fotos/upload', { name: 'n ã.txt', size: 7 })
    const url = new URL(body.url)
    expect(url.host).toBe('meu-bucket.s3.us-east-1.amazonaws.com')
    expect(url.pathname).toBe('/fotos/n%20%C3%A3.txt')
    expect(url.searchParams.get('X-Amz-SignedHeaders')!.split(';')).toEqual(expect.arrayContaining(['content-length', 'if-none-match', 'host']))
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300')
    expect([...url.searchParams.keys()].join()).not.toMatch(/checksum-crc/i)
  })

  it('ao remover uma pasta, apaga só o marcador dela', async () => {
    const sent: { name: string; input: object }[] = []
    let keys = ['fotos/vazia/']
    vi.spyOn(S3Client.prototype, 'send').mockImplementation(async (command: { constructor: { name: string }; input: object }) => {
      sent.push({ name: command.constructor.name, input: command.input })
      return { Contents: keys.map(Key => ({ Key })) }
    })
    expect((await call('POST', '/admin/folders/delete', { path: 'fotos/vazia' })).status).toBe(200)
    expect(sent.map(s => s.name)).toEqual(['ListObjectsV2Command', 'DeleteObjectCommand'])
    expect(sent[1]!.input).toEqual({ Bucket: 'meu-bucket', Key: 'fotos/vazia/' })
    for (keys of [['fotos/vazia/', 'fotos/vazia/a.txt'], ['fotos/vazia/sub/']]) {
      sent.length = 0
      expect((await call('POST', '/admin/folders/delete', { path: 'fotos/vazia' })).status).toBe(409)
      expect(sent.map(s => s.name)).toEqual(['ListObjectsV2Command'])
    }
  })

  it('baixa sempre como anexo', async () => {
    await newLink()
    const { body } = await visitor('POST', '/public/fotos/download', { path: 'a.html' })
    expect(new URL(body.url).searchParams.get('response-content-disposition')).toMatch(/^attachment/)
  })
})
