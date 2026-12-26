// Servidor local (só neste computador): mesmo roteador da Lambda, com pastas em data/ no lugar dos buckets.
import { createServer } from 'node:http'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { dispatch } from './src/router.ts'

const PORT = 3021
const data = join(import.meta.dirname, 'data')
process.env.LOCAL_DATA_DIR = join(data, 'system')
process.env.LOCAL_FILES_DIR = join(data, 'files')
process.env.JWT_LOCAL_SECRET ??= 'chave-usada-apenas-em-desenvolvimento-local'
process.env.ADMIN_EMAILS ??= 'admin@example.com'

const filesDir = process.env.LOCAL_FILES_DIR
if (!existsSync(filesDir)) {
  for (const [path, body] of Object.entries({
    'fotos/2026/praia.txt': 'Uma foto da praia (de mentira).',
    'fotos/2026/festa/bolo.txt': 'Uma foto do bolo (de mentira).',
    'fotos/leia-me.txt': 'Pasta de exemplo.',
    'documentos/contrato.txt': 'Não deveria aparecer no link de fotos.',
  })) {
    await mkdir(dirname(join(filesDir, path)), { recursive: true })
    await writeFile(join(filesDir, path), body)
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url!, `http://localhost:${PORT}`)
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const body = Buffer.concat(chunks)

  // Faz o papel das URLs pré-assinadas do S3
  if (url.pathname.startsWith('/dev-files/')) {
    const path = resolve(filesDir, decodeURIComponent(url.pathname.slice('/dev-files/'.length)))
    if (!path.startsWith(filesDir + sep)) return void res.writeHead(400).end()
    if (req.method === 'PUT') {
      if (existsSync(path)) return void res.writeHead(412).end()
      if (body.length !== Number(url.searchParams.get('size'))) return void res.writeHead(403).end()
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, body)
      return void res.writeHead(200).end()
    }
    if (!existsSync(path)) return void res.writeHead(404).end()
    res.writeHead(200, { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.split(sep).pop()!)}` })
    return void createReadStream(path).pipe(res)
  }

  const result = await dispatch({
    method: req.method!,
    path: url.pathname,
    headers: req.headers as Record<string, string>,
    query: Object.fromEntries(url.searchParams),
    rawBody: body.length ? body.toString('utf-8') : null,
  })
  res.writeHead(result.statusCode, result.headers).end(result.body)
}).listen(PORT, '127.0.0.1', async () => {
  const { version } = JSON.parse(await readFile(join(import.meta.dirname, 'package.json'), 'utf-8'))
  console.log(`API ${version} em http://localhost:${PORT} — entre com ${process.env.ADMIN_EMAILS}`)
})
