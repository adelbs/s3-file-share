/** Endereço sorteado, sem caracteres que se confundem (0/o, 1/l/i) */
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

/** Regra simples para avisar quem digita o endereço: curto ou sem nenhum número. Não mede segurança. */
export const isEasyToGuess = (slug: string) => slug.length < 8 || !/\d/.test(slug)
