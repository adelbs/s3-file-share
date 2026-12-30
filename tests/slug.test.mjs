import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isEasyToGuess, randomSlug } from '../apps/web/src/lib/slug.ts'

test('aviso de endereço fácil de adivinhar: curto ou sem número', () => {
  for (const slug of ['fotos', 'fotos26', 'aniversario-da-familia']) assert.equal(isEasyToGuess(slug), true, slug)
  for (const slug of ['fotos-praia-2026', 'k7mq2xw9']) assert.equal(isEasyToGuess(slug), false, slug)
})

test('endereço sorteado tem 10 caracteres sem ambiguidade', () => {
  for (let i = 0; i < 100; i++) assert.match(randomSlug(), /^[a-hjkmnp-z2-9]{10}$/)
})
