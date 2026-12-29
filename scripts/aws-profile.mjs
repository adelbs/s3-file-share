// Perfis do AWS CLI neste computador. Lê e grava os arquivos direto: pelo `aws configure set`, a chave apareceria na lista de processos.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, truncateSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const credentialsFile = () => process.env.AWS_SHARED_CREDENTIALS_FILE || join(homedir(), '.aws/credentials')
const configFile = () => process.env.AWS_CONFIG_FILE || join(homedir(), '.aws/config')
const sections = file => (existsSync(file) ? [...readFileSync(file, 'utf-8').matchAll(/^\s*\[\s*(?:profile\s+)?([^\]]+?)\s*\]/gm)].map(m => m[1]) : [])

export const hasProfile = name => sections(credentialsFile()).includes(name) || sections(configFile()).includes(name)

/** Acrescenta o perfil no fim dos arquivos. Se falhar, eles voltam ao que eram. */
export function addProfile(name, { id, secret, region }) {
  const undo = []
  try {
    for (const [file, body] of [
      [credentialsFile(), `[${name}]\naws_access_key_id = ${id}\naws_secret_access_key = ${secret}\n`],
      [configFile(), `[profile ${name}]\nregion = ${region}\n`],
    ]) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      const existed = existsSync(file)
      const size = existed ? statSync(file).size : 0
      undo.unshift(() => (existed ? truncateSync(file, size) : rmSync(file, { force: true })))
      const before = existed ? readFileSync(file, 'utf-8') : ''
      appendFileSync(file, `${before && !before.endsWith('\n') ? '\n' : ''}${before ? '\n' : ''}${body}`, { mode: 0o600 })
    }
  } catch (e) {
    for (const back of undo) try { back() } catch { /* o erro que importa é o da gravação */ }
    throw e
  }
}
