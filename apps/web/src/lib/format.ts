import type { Permission } from './api.ts'

export const permissionLabels: Record<Permission, string> = {
  view: 'Ver a lista', download: 'Baixar', upload: 'Enviar', delete: 'Remover',
}

export function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++ }
  return `${bytes.toLocaleString('pt-BR', { maximumFractionDigits: i ? 1 : 0 })} ${units[i]}`
}

export const formatDate = (iso: string) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''

/** Sem caracteres que se confundem (0/o, 1/l/i) */
export function randomSlug(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  let out = ''
  while (out.length < 10) {
    for (const n of crypto.getRandomValues(new Uint8Array(16))) {
      // Descarta a sobra para todas as letras terem a mesma chance
      if (n < 256 - (256 % alphabet.length) && out.length < 10) out += alphabet[n % alphabet.length]
    }
  }
  return out
}
