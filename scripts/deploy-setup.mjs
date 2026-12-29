// Prepara a publicação na AWS, uma vez, com a conta de administrador: stack base com o teto de permissões, segredo das
// sessões, publicação com esse teto e usuário de publicação. Receita completa no README.
// Uso: AWS_PROFILE=<administrador> npm run deploy:setup
// Pode ser repetido: confere o que já existe, faz só o que falta e nunca troca chave nem segredo.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { addProfile, hasProfile } from './aws-profile.mjs'

const ROOT = join(import.meta.dirname, '..')
const REGION = 'us-east-1'
const BASE = 's3-file-share-base'
const DEPLOY = 's3-file-share-deploy' // usuário IAM, perfil deste computador e início do nome das políticas
const SECRET = '/s3-file-share/jwt-secret'
const BOUNDARY = 's3-file-share-boundary'
const ADMIN_HINT = 'Rode como administrador: AWS_PROFILE=<perfil de administrador> npm run deploy:setup'
class Stop extends Error {}

const read = (cmd, ...args) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const npm = (args, env = {}) => execFileSync('npm', ['run', ...args], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } })

function aws(args, env = {}) {
  try {
    const out = execFileSync('aws', [...args, '--region', REGION, '--output', 'json'], { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } })
    return out.trim() ? JSON.parse(out) : {}
  } catch (e) {
    // Só o stderr: a saída normal pode trazer a chave criada
    const reason = String(e.stderr ?? '').trim()
    const denied = /AccessDenied|not authorized/i.test(reason)
    throw Object.assign(new Stop(`A AWS recusou "${args.slice(0, 2).join(' ')}": ${reason || 'sem resposta válida'}${denied ? `\n${ADMIN_HINT}` : ''}`), { missing: /NoSuchEntity|NotFound|does not exist|\(404\)/.test(reason) })
  }
}
/** null = não existe. Qualquer outro erro para tudo: falta de acesso não pode parecer "ainda não criado". */
const find = args => { try { return aws(args) } catch (e) { if (e.missing) return null; throw e } }

// ── Conferências, sem criar nada ─────────────────────────────────────────────

function readConfig() {
  const file = join(ROOT, 'infra/samconfig.toml')
  if (!existsSync(file)) throw new Stop('Falta infra/samconfig.toml. Copie infra/samconfig.example.toml e preencha.')
  const text = readFileSync(file, 'utf-8')
  const left = text.match(/\b(PREENCHER|CONTA|ZONA)\b|\bexemplo\.com\b|\bZ0{5,}\b/)
  if (left) throw new Stop(`Falta preencher infra/samconfig.toml: ainda tem "${left[0]}". Nada foi criado.`)
  const get = re => text.match(re)?.[1]
  const config = {
    stack: get(/^stack_name\s*=\s*"([^"]+)"/m), account: get(/^s3_bucket\s*=\s*"[^"]*-(\d{12})-/m), tag: get(/^tags\s*=\s*"project=([^"]+)"/m),
    domain: get(/AppDomainName=([^"\s]+)/), zone: get(/HostedZoneId=([^"\s]+)/),
  }
  const absent = Object.keys(config).filter(k => !config[k])
  if (absent.length) throw new Stop(`Não achei em infra/samconfig.toml: ${absent.join(', ')}. Nada foi criado.`)
  return { ...config, files: get(/^\s*"FilesBucketName=([^"]+)"/m) }
}

function checkComputer() {
  if (!process.env.AWS_PROFILE) throw new Stop(`Falta dizer qual é o perfil de administrador.\n${ADMIN_HINT}`)
  if (process.env.AWS_PROFILE.endsWith('-deploy')) throw new Stop(`${process.env.AWS_PROFILE} é um perfil de publicação.\n${ADMIN_HINT}`)
  // Chaves soltas no ambiente valeriam no lugar do perfil
  for (const k of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN']) delete process.env[k]
  for (const cmd of ['aws', 'sam']) try { read(cmd, '--version') } catch { throw new Stop(`Falta instalar o comando "${cmd}".`) }
  if (!existsSync(join(ROOT, 'node_modules'))) throw new Stop('Rode antes: npm install')
  // O que vai ao ar precisa ser o que está na main
  if (read('git', 'status', '--porcelain')) throw new Stop('Há alterações não commitadas. Faça o commit antes.')
  if (read('git', 'branch', '--show-current') !== 'main') throw new Stop('A publicação é feita só a partir da main.')
}

/** true = pronto, false = ainda não existe */
function stackReady(name) {
  const status = find(['cloudformation', 'describe-stacks', '--stack-name', name])?.Stacks[0].StackStatus
  if (!status || status === 'REVIEW_IN_PROGRESS') return false
  if (/^(CREATE|UPDATE|UPDATE_ROLLBACK|IMPORT)_COMPLETE$/.test(status)) return true
  throw new Stop(`O stack ${name} está em ${status}. ${/IN_PROGRESS$/.test(status) ? 'Espere terminar e rode de novo.' : 'Veja o motivo no console do CloudFormation, apague o stack e rode de novo.'}`)
}

/** No ar, e com o teto em todos os papéis: sem ele, o usuário de publicação seria recusado ao alterar um papel */
function sitePublished({ stack }) {
  if (!stackReady(stack)) return false
  const roles = aws(['cloudformation', 'describe-stack-resources', '--stack-name', stack]).StackResources.filter(r => r.ResourceType === 'AWS::IAM::Role')
  if (roles.some(r => !aws(['iam', 'get-role', '--role-name', r.PhysicalResourceId]).Role.PermissionsBoundary?.PermissionsBoundaryArn.endsWith(`/${BOUNDARY}`))) return false
  const bucket = aws(['cloudformation', 'describe-stacks', '--stack-name', stack]).Stacks[0].Outputs?.find(o => o.OutputKey === 'AppBucketName')?.OutputValue
  return Boolean(bucket && find(['s3api', 'head-object', '--bucket', bucket, '--key', 'index.html']))
}

/** Uma política por arquivo: iam-deploy-policy.json → s3-file-share-deploy, iam-deploy-policy-shared.json → s3-file-share-deploy-shared */
const policyFiles = ({ account }) => readdirSync(join(ROOT, 'infra')).filter(f => /^iam-deploy-policy.*\.json$/.test(f)).sort().map(file => {
  const name = file.replace('iam-deploy-policy', DEPLOY).replace('.json', '')
  return { file, name, arn: `arn:aws:iam::${account}:policy/${name}` }
})

/** O arquivo com os dados deste projeto no lugar do que não vai para o Git ou só existe depois da primeira publicação */
function policyDocument(file, config) {
  const resources = aws(['cloudformation', 'describe-stack-resources', '--stack-name', config.stack]).StackResources
  const id = type => resources.find(r => r.ResourceType === type)?.PhysicalResourceId ?? 'PREENCHER'
  const text = readFileSync(join(ROOT, 'infra', file), 'utf-8')
    .replaceAll('PREENCHER_OAC', id('AWS::CloudFront::OriginAccessControl'))
    .replaceAll('PREENCHER_HEADERS', id('AWS::CloudFront::ResponseHeadersPolicy'))
    .replaceAll('hostedzone/PREENCHER"', `hostedzone/${config.zone}"`).replaceAll('hostedzone/ZONA"', `hostedzone/${config.zone}"`)
    .replace(/\bCONTA\b/g, config.account).replaceAll('share.exemplo.com.br', config.domain)
  if (/PREENCHER|exemplo\.com|\bZONA\b/.test(text)) throw new Stop(`Não consegui preencher infra/${file}. A política não foi criada.`)
  return JSON.stringify(JSON.parse(text))
}

const identity = (env = {}) => aws(['sts', 'get-caller-identity'], env)
const deployArn = ({ account }) => `arn:aws:iam::${account}:user/${DEPLOY}`

/** true = perfil deste computador funcionando; false = criar a chave. Nunca troca uma chave existente. */
function keyReady(config, user) {
  if (hasProfile(DEPLOY)) {
    let arn
    try { arn = identity({ AWS_PROFILE: DEPLOY }).Arn } catch { throw new Stop(`O perfil ${DEPLOY} existe neste computador, mas a AWS não aceita a chave dele. Confira a chave no IAM e o perfil em ~/.aws. Nada foi trocado.`) }
    if (arn !== deployArn(config)) throw new Stop(`O perfil ${DEPLOY} deste computador é de outro usuário ou de outra conta. Nada foi trocado.`)
    return true
  }
  if (user && aws(['iam', 'list-access-keys', '--user-name', DEPLOY]).AccessKeyMetadata.length) {
    throw new Stop(`O usuário ${DEPLOY} já tem uma chave, mas ela não está neste computador. Se nenhum outro computador a usa, apague a chave no IAM e rode de novo.`)
  }
  return false
}

// ── Passos ───────────────────────────────────────────────────────────────────

function plan(config) {
  const { files } = config
  // O stack base pode ser anterior ao teto: nesse caso, é atualizado
  const base = stackReady(BASE) && Boolean(find(['iam', 'get-policy', '--policy-arn', `arn:aws:iam::${config.account}:policy/${BOUNDARY}`]))
  const user = find(['iam', 'get-user', '--user-name', DEPLOY])
  const attached = user ? aws(['iam', 'list-attached-user-policies', '--user-name', DEPLOY]).AttachedPolicies.map(p => p.PolicyName) : []
  return [
    { label: `Stack ${BASE}: buckets e teto de permissões`, done: base, run: () => npm(['deploy:base', ...(files ? ['--', '--parameter-overrides', `FilesBucketName=${files}`] : [])]) },
    { label: `Segredo que assina as sessões (${SECRET})`, done: aws(['ssm', 'describe-parameters', '--parameter-filters', `Key=Name,Values=${SECRET}`]).Parameters.length > 0, run: () => npm(['deploy:secret']) },
    { label: `Publicação com o teto de permissões, em https://${config.domain}`, done: sitePublished(config), run: () => npm(['deploy']) },
    { label: `Usuário de publicação ${DEPLOY}`, done: Boolean(user), run: () => aws(['iam', 'create-user', '--user-name', DEPLOY, '--tags', `Key=project,Value=${config.tag}`]) },
    ...policyFiles(config).map(p => ({ label: `Política ${p.name}`, done: attached.includes(p.name), run() {
      if (!find(['iam', 'get-policy', '--policy-arn', p.arn])) aws(['iam', 'create-policy', '--policy-name', p.name, '--policy-document', policyDocument(p.file, config), '--tags', `Key=project,Value=${config.tag}`])
      aws(['iam', 'attach-user-policy', '--user-name', DEPLOY, '--policy-arn', p.arn])
    } })),
    { label: `Chave e perfil ${DEPLOY} neste computador`, done: keyReady(config, user), run: () => createKey(config) },
  ]
}

async function createKey(config) {
  const { AccessKeyId: id, SecretAccessKey: secret } = aws(['iam', 'create-access-key', '--user-name', DEPLOY]).AccessKey ?? {}
  try { addProfile(DEPLOY, { id, secret, region: REGION }) } catch (e) {
    let after = 'A chave criada foi apagada na AWS.'
    try { aws(['iam', 'delete-access-key', '--user-name', DEPLOY, '--access-key-id', id]) } catch { after = `ATENÇÃO: não consegui apagar a chave criada. Apague as chaves do usuário ${DEPLOY} no IAM.` }
    throw new Stop(`Não consegui gravar o perfil ${DEPLOY} (${e.code ?? 'erro'}). ${after}`)
  }
  // Chave nova leva alguns segundos para valer
  for (let i = 0; i < 12; i++) {
    try { if (identity({ AWS_PROFILE: DEPLOY }).Arn === deployArn(config)) return } catch { /* ainda não vale */ }
    await sleep(Number(process.env.SETUP_WAIT_MS ?? 5000))
  }
  throw new Stop(`O perfil ${DEPLOY} foi gravado, mas a AWS ainda não aceita a chave. Espere um minuto e rode de novo para conferir.`)
}

async function main() {
  checkComputer()
  const config = readConfig()
  const me = identity()
  if (/-deploy$/.test(me.Arn)) throw new Stop(`${me.Arn.split('/').at(-1)} é um usuário de publicação.\n${ADMIN_HINT}`)
  if (me.Account !== config.account) throw new Stop(`O perfil ${process.env.AWS_PROFILE} é da conta ${me.Account}, e infra/samconfig.toml é da conta ${config.account}. Nada foi criado.`)

  const steps = plan(config)
  console.log(`\nProjeto ${config.tag} · conta ${me.Account} · ${REGION}\nComo ${me.Arn}\n`)
  for (const s of steps) console.log(`  ${s.done ? '✓ já existe ' : '• a fazer   '} ${s.label}`)
  const todo = steps.filter(s => !s.done)
  if (!todo.length) return console.log('\n✓ Nada a fazer: a publicação já está preparada. Use npm run deploy.')

  // Todas as perguntas antes de criar qualquer coisa
  const input = createInterface({ input: process.stdin })
  const lines = input[Symbol.asyncIterator]()
  const ask = async question => { process.stdout.write(question); const { value, done } = await lines.next(); if (done) throw new Stop('\nCancelado. Nada foi criado.'); return value.trim() }
  try {
    console.log()
    if (!/^s(im)?$/i.test(await ask('Fazer agora o que falta? (s/n) '))) throw new Stop('Cancelado. Nada foi criado.')
  } finally { input.close() }

  for (const s of todo) {
    console.log(`\n→ ${s.label}`)
    try { await s.run() } catch (e) {
      throw new Stop(`${e instanceof Stop ? e.message : 'O comando acima falhou.'}\nParou em: ${s.label}. O que foi feito antes continua valendo: corrija e rode de novo para seguir daqui.`)
    }
  }
  console.log(`\n✓ Publicação preparada: https://${config.domain}\nSaia da conta de administrador. Daqui em diante, npm run deploy usa o perfil ${DEPLOY}.`)
}

try { await main() } catch (e) {
  if (!(e instanceof Stop)) throw e
  console.error(`✗ ${e.message}`)
  process.exitCode = 1
}
