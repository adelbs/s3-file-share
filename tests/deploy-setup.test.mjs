// Preparação da publicação, num repositório temporário. aws, sam e npm são trocados por um comando falso que guarda o estado
// num arquivo: nada aqui acessa a AWS.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CONTA = '123456789012'
const SEGREDO = 'segredo-que-nao-pode-aparecer'
const USUARIO = 's3-file-share-deploy'
const CONFIG = `stack_name = "s3-file-share"
s3_bucket = "s3-file-share-deploy-${CONTA}-us-east-1-an"
tags = "project=s3-file-share"
parameter_overrides = [
  "AppDomainName=app.teste.dev",
  "HostedZoneId=Z123",
]
`
const FALSO = `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path')
const base = path.join(__dirname, '..'), cmd = path.basename(process.argv[1]), args = process.argv.slice(2), linha = [cmd, ...args].join(' ')
const arq = path.join(base, 'estado.json'), e = JSON.parse(fs.readFileSync(arq, 'utf-8'))
fs.appendFileSync(path.join(base, 'log'), linha + '\\n')
const perfil = process.env.AWS_PROFILE, arg = n => args[args.indexOf(n) + 1]
const sai = o => { fs.writeFileSync(arq, JSON.stringify(e)); console.log(JSON.stringify(o ?? {})); process.exit(0) }
const erro = m => { console.error('An error occurred ' + m); process.exit(254) }
if (process.env.FALHA && (linha + ' ').startsWith(process.env.FALHA + ' ')) erro('(Falha) de teste')
if (cmd === 'sam') process.exit(0)
if (cmd === 'npm') {
  if (args[1] === 'deploy:base') { e.stacks['s3-file-share-base'] = 'CREATE_COMPLETE'; e.politicas['s3-file-share-boundary'] = {} }
  if (args[1] === 'deploy:secret') e.segredo = true
  if (args[1] === 'deploy') { e.stacks['s3-file-share'] = 'CREATE_COMPLETE'; e.site = true; e.teto = true; e.publicou = perfil }
  sai()
}
if (args[0] === '--version') process.exit(0)
if (perfil === 'comum' && args[0] === 'iam') erro('(AccessDenied) when calling the operation')
switch (args[0] + ' ' + args[1]) {
  case 'sts get-caller-identity': if (perfil === '${USUARIO}' && !e.chaves) erro('(InvalidClientTokenId)'); sai({ Account: perfil === 'outra' ? '999999999999' : '${CONTA}', Arn: 'arn:aws:iam::${CONTA}:user/' + (perfil === 'disfarce' ? '${USUARIO}' : perfil) })
  case 'cloudformation describe-stacks': { const s = e.stacks[arg('--stack-name')]; s ? sai({ Stacks: [{ StackStatus: s, Outputs: [{ OutputKey: 'AppBucketName', OutputValue: 'site' }] }] }) : erro('(ValidationError): Stack does not exist') }
  case 'cloudformation describe-stack-resources': sai({ StackResources: [{ ResourceType: 'AWS::IAM::Role', PhysicalResourceId: 'papel' }, { ResourceType: 'AWS::CloudFront::OriginAccessControl', PhysicalResourceId: 'OAC1' }, { ResourceType: 'AWS::CloudFront::ResponseHeadersPolicy', PhysicalResourceId: 'CAB1' }] })
  case 'iam get-role': sai({ Role: e.teto ? { PermissionsBoundary: { PermissionsBoundaryArn: 'arn:x:policy/s3-file-share-boundary' } } : {} })
  case 's3api head-object': e.site ? sai() : erro('(404) when calling the HeadObject operation: Not Found')
  case 'ssm describe-parameters': sai({ Parameters: e.segredo ? [{}] : [] })
  case 'iam get-user': e.usuario ? sai({ User: {} }) : erro('(NoSuchEntity)')
  case 'iam create-user': e.usuario = true; sai()
  case 'iam list-attached-user-policies': sai({ AttachedPolicies: e.ligadas.map(PolicyName => ({ PolicyName })) })
  case 'iam get-policy': e.politicas[arg('--policy-arn').split('/')[1]] ? sai() : erro('(NoSuchEntity)')
  case 'iam create-policy': e.politicas[arg('--policy-name')] = JSON.parse(arg('--policy-document')); sai()
  case 'iam attach-user-policy': e.ligadas.push(arg('--policy-arn').split('/')[1]); sai()
  case 'iam list-access-keys': sai({ AccessKeyMetadata: Array(e.chaves).fill({}) })
  case 'iam create-access-key': e.chaves++; sai({ AccessKey: { AccessKeyId: 'AKIATESTE', SecretAccessKey: '${SEGREDO}' } })
  case 'iam delete-access-key': e.chaves--; sai()
}
erro('comando não previsto: ' + linha)
`
const RESPOSTAS = 's\n'
const NADA_CRIADO = /npm run|create-|attach-|put-/

/** Um computador e uma conta só deste teste, para eles poderem rodar ao mesmo tempo */
function montar(t) {
  const base = mkdtempSync(join(tmpdir(), 'deploy-setup-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const repo = join(base, 'repo')
  const git = cmd => execSync(`git ${cmd}`, { cwd: repo, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] })
  const ler = f => readFileSync(join(base, f), 'utf-8')
  const estado = () => JSON.parse(ler('estado.json'))
  const muda = x => writeFileSync(join(base, 'estado.json'), JSON.stringify({ ...estado(), ...x }))
  const comandos = () => (existsSync(join(base, 'log')) ? ler('log') : '')
  const credenciais = () => ler('aws/credentials')
  const samconfig = texto => { writeFileSync(join(repo, 'infra/samconfig.toml'), texto); git('add -A'); git('commit -qm config') }
  const rodar = async (input = RESPOSTAS, env = {}) => {
    rmSync(join(base, 'log'), { force: true })
    const limpo = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('AWS_')))
    const p = spawn('node', ['scripts/deploy-setup.mjs'], { cwd: repo, env: { ...limpo, PATH: `${base}/bin:${process.env.PATH}`, AWS_PROFILE: 'admin', AWS_SHARED_CREDENTIALS_FILE: join(base, 'aws/credentials'), AWS_CONFIG_FILE: join(base, 'aws/config'), SETUP_WAIT_MS: '1', ...env } })
    let saida = ''
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf-8').on('data', x => { saida += x })
    p.stdin.on('error', () => {}).end(input)
    const [codigo] = await once(p, 'close')
    assert.ok(!(saida + comandos()).includes(SEGREDO), 'a chave apareceu')
    return { ok: codigo === 0, saida }
  }

  for (const d of ['repo/infra', 'repo/node_modules', 'bin', 'aws']) mkdirSync(join(base, d), { recursive: true })
  for (const c of ['npm', 'aws', 'sam']) { writeFileSync(join(base, 'bin', c), FALSO); chmodSync(join(base, 'bin', c), 0o755) }
  writeFileSync(join(base, 'aws/credentials'), '[default]\naws_access_key_id = X')
  writeFileSync(join(base, 'estado.json'), JSON.stringify({ stacks: {}, segredo: false, site: false, usuario: false, politicas: {}, ligadas: [], chaves: 0 }))
  cpSync(join(import.meta.dirname, '../scripts'), join(repo, 'scripts'), { recursive: true })
  writeFileSync(join(repo, 'infra/iam-deploy-policy.json'), '{ "Resource": "arn:aws:s3:::x-CONTA-y" }')
  writeFileSync(join(repo, 'infra/iam-deploy-policy-shared.json'), '{ "Resource": ["origin-access-control/PREENCHER_OAC", "response-headers-policy/PREENCHER_HEADERS", "hostedzone/PREENCHER", "hostedzone/ZONA", "*.share.exemplo.com.br"] }')
  writeFileSync(join(repo, 'infra/samconfig.toml'), CONFIG)
  git('init -qb main'); git('config user.email t@t'); git('config user.name t'); git('config commit.gpgsign false'); git('add -A'); git('commit -qm inicial')
  return { base, repo, git, ler, estado, muda, comandos, credenciais, samconfig, rodar }
}

describe('deploy:setup', { concurrency: 4 }, () => {
  test('do zero: cria tudo na ordem, com a política restrita só depois da primeira publicação', async t => {
    const { base, git, estado, comandos, credenciais, rodar, ler } = montar(t)
    const r = await rodar()
    assert.ok(r.ok, r.saida)
    const feitos = comandos().split('\n').map(l => l.match(/npm run ([\w:]+)|iam ((?:create|attach)-[\w-]+)/)).filter(Boolean).map(m => m[1] ?? m[2])
    assert.deepEqual(feitos, ['deploy:base', 'deploy:secret', 'deploy', 'create-user', 'create-policy', 'attach-user-policy', 'create-policy', 'attach-user-policy', 'create-access-key'])
    const e = estado()
    assert.equal(e.publicou, 'admin')
    assert.deepEqual(e.ligadas.sort(), [USUARIO, `${USUARIO}-shared`])
    assert.equal(e.politicas[USUARIO].Resource, `arn:aws:s3:::x-${CONTA}-y`)
    assert.deepEqual(e.politicas[`${USUARIO}-shared`].Resource, ['origin-access-control/OAC1', 'response-headers-policy/CAB1', 'hostedzone/Z123', 'hostedzone/Z123', '*.app.teste.dev'])
    assert.equal(credenciais(), `[default]\naws_access_key_id = X\n\n[${USUARIO}]\naws_access_key_id = AKIATESTE\naws_secret_access_key = ${SEGREDO}\n`)
    assert.equal(ler('aws/config'), `[profile ${USUARIO}]\nregion = us-east-1\n`)
    assert.equal(statSync(join(base, 'aws/config')).mode & 0o777, 0o600)
    assert.doesNotMatch(r.saida, /ATENÇÃO/)
    assert.equal(git('status --porcelain'), '')
  })

  test('repetir: nada a fazer, sem perguntas e sem trocar nada', async t => {
    const { estado, comandos, credenciais, rodar } = montar(t)
    assert.ok((await rodar()).ok)
    const antes = [estado(), credenciais()]
    const r = await rodar('')
    assert.ok(r.ok, r.saida)
    assert.match(r.saida, /Nada a fazer/)
    assert.doesNotMatch(comandos(), NADA_CRIADO)
    assert.deepEqual([estado(), credenciais()], antes)
  })

  test('falha em qualquer passo: para ali, e rodar de novo segue do mesmo ponto', async t => {
    const { estado, rodar } = montar(t)
    for (const falha of ['npm run deploy:base', 'npm run deploy:secret', 'npm run deploy', 'aws iam create-user', 'aws iam create-policy', 'aws iam attach-user-policy', 'aws iam create-access-key']) {
      const r = await rodar(RESPOSTAS, { FALHA: falha })
      assert.equal(r.ok, false, falha)
      assert.match(r.saida, /Parou em: [\s\S]*rode de novo/, falha)
    }
    const r = await rodar('s\n')
    assert.ok(r.ok, r.saida)
    const e = estado()
    assert.deepEqual([e.chaves, e.ligadas.length, e.site], [1, 2, true])
  })

  test('site que não chegou a ser enviado conta como primeira publicação por fazer', async t => {
    const { muda, comandos, rodar } = montar(t)
    assert.ok((await rodar()).ok)
    muda({ site: false })
    assert.ok((await rodar('s\n')).ok)
    assert.deepEqual(comandos().match(/npm run \S+/g), ['npm run deploy'])
  })

  test('recusas: nada é criado', async t => {
    const { repo, git, muda, comandos, samconfig, rodar } = montar(t)
    const recusa = async (re, input, env) => { const r = await rodar(input, env); assert.equal(r.ok, false); assert.match(r.saida, re); assert.doesNotMatch(comandos(), NADA_CRIADO) }
    await recusa(/Falta dizer qual é o perfil/, '', { AWS_PROFILE: '' })
    await recusa(/é um perfil de publicação/, '', { AWS_PROFILE: USUARIO })
    await recusa(/é um usuário de publicação/, '', { AWS_PROFILE: 'disfarce' })
    await recusa(/AccessDenied[\s\S]*Rode como administrador/, '', { AWS_PROFILE: 'comum' })
    await recusa(/é da conta 999999999999/, '', { AWS_PROFILE: 'outra' })
    await recusa(/Cancelado/, 'n\n')
    await recusa(/Cancelado/, '')
    muda({ stacks: { 's3-file-share': 'ROLLBACK_COMPLETE' } }); await recusa(/s3-file-share está em ROLLBACK_COMPLETE/); muda({ stacks: {} })
    writeFileSync(join(repo, 'x.txt'), ''); await recusa(/não commitadas/); rmSync(join(repo, 'x.txt'))
    git('checkout -qb outra'); await recusa(/a partir da main/); git('checkout -q main')
    for (const [de, para] of [['Z123', 'PREENCHER'], ['Z123', 'ZONA'], [`s3-file-share-deploy-${CONTA}`, 's3-file-share-deploy-CONTA'], ['app.teste.dev', 'share.exemplo.com.br']]) { samconfig(CONFIG.replace(de, para)); await recusa(/Falta preencher/) }
    rmSync(join(repo, 'infra/samconfig.toml')); git('add -A'); git('commit -qm sem'); await recusa(/samconfig\.example\.toml/)
  })

  test('chave: não cria outra se já houver uma, e apaga a criada se não conseguir gravar', async t => {
    const { base, estado, muda, comandos, credenciais, rodar } = montar(t)
    muda({ usuario: true, chaves: 1 })
    assert.match((await rodar()).saida, /já tem uma chave/)
    writeFileSync(join(base, 'aws/credentials'), `[${USUARIO}]\naws_access_key_id = X\n`)
    muda({ chaves: 0 })
    assert.match((await rodar()).saida, /não aceita a chave dele/)
    assert.doesNotMatch(comandos(), NADA_CRIADO)

    writeFileSync(join(base, 'aws/credentials'), '[default]\n')
    muda({ usuario: false })
    writeFileSync(join(base, 'aws/config'), '', { mode: 0o400 })
    const r = await rodar()
    assert.match(r.saida, /A chave criada foi apagada na AWS/)
    assert.equal(estado().chaves, 0)
    assert.equal(credenciais(), '[default]\n')
  })

  test('stack no ar sem o teto: atualiza a base, publica com ele e só então cria o usuário', async t => {
    const { muda, comandos, rodar } = montar(t)
    muda({ stacks: { 's3-file-share-base': 'CREATE_COMPLETE', 's3-file-share': 'UPDATE_COMPLETE' }, segredo: true, site: true, teto: false })
    const r = await rodar()
    assert.ok(r.ok, r.saida)
    assert.deepEqual(comandos().match(/npm run \S+|iam create-user/g), ['npm run deploy:base', 'npm run deploy', 'iam create-user'])
  })
})
