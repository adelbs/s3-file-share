import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url))
const manifest = JSON.parse(read('apps/web/public/manifest.json'))
const pngSize = png => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`

test('a política do site permite o manifesto', () => {
  const csp = /"(default-src [^"]+)"/.exec(read('infra/template.yaml').toString())[1]
  assert.match(csp, /manifest-src 'self'/)
})

test('os ícones do app existem no tamanho declarado', () => {
  for (const { src, sizes } of manifest.icons) assert.equal(pngSize(read(`apps/web/public${src}`)), sizes, src)
  assert.equal(pngSize(read('apps/web/public/apple-touch-icon.png')), '180x180')
})

test('o app é só do administrador: abre em /admin e a página não traz o manifesto', () => {
  assert.equal(manifest.start_url, '/admin')
  assert.equal(manifest.scope, '/admin')
  assert.doesNotMatch(read('apps/web/index.html').toString(), /rel="manifest"/)
})
