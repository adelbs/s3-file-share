// Gera dist/lambda.mjs. O AWS SDK vai no bundle: a versão fica fixa e testada (a assinatura das URLs depende dela).
import { build } from 'esbuild'
import { rm } from 'node:fs/promises'

await rm('dist', { recursive: true, force: true })
await build({
  entryPoints: ['src/lambda.ts'],
  outfile: 'dist/lambda.mjs',
  bundle: true,
  minify: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  mainFields: ['module', 'main'],
  // Dependências CommonJS do SDK ainda usam require()
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
})
