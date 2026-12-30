// Instalar o site como app, só para o administrador. Sem service worker: o app não funciona sem internet,
// e o site é servido sem cache, então cada abertura traz a versão atual.
import { useEffect, useSyncExternalStore } from 'react'

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** Como instalar neste aparelho: pedido do navegador ou passo a passo. null = já instalado ou sem suporte */
export type InstallMethod = 'prompt' | 'ios' | 'android' | 'mac-safari' | null

const DISMISSED = 'installDismissed'

let promptEvent: InstallPromptEvent | null = null
let installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
let dismissed = localStorage.getItem(DISMISSED) === '1'

const listeners = new Set<() => void>()
const notify = () => listeners.forEach(l => l())
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

// Os eventos podem chegar antes de a tela existir: por isso ficam aqui, fora dos componentes
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault()
  promptEvent = e as InstallPromptEvent
  notify()
})
window.addEventListener('appinstalled', () => { installed = true; promptEvent = null; notify() })

function manualMethod(): InstallMethod {
  const ua = navigator.userAgent
  // O iPad se apresenta como Mac; o toque é o que diferencia
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/.test(ua)) return 'android'
  // Safari 17 ou mais novo. Outros navegadores do Mac também dizem "Safari", mas não "Version/"
  if (/Macintosh/.test(ua) && /Version\/(1[7-9]|[2-9]\d).*Safari/.test(ua) && !/Chrome|Edg|OPR/.test(ua)) return 'mac-safari'
  return null
}

const currentMethod = (): InstallMethod => (installed ? null : promptEvent ? 'prompt' : manualMethod())

export const useInstallMethod = () => useSyncExternalStore(subscribe, currentMethod)
export const useInstallDismissed = () => useSyncExternalStore(subscribe, () => dismissed)

export function dismissInstall() {
  localStorage.setItem(DISMISSED, '1')
  dismissed = true
  notify()
}

/** Abre o pedido do navegador, que só pode ser usado uma vez */
export async function promptInstall(): Promise<void> {
  const event = promptEvent
  if (!event) return
  await event.prompt()
  const { outcome } = await event.userChoice
  promptEvent = null
  if (outcome === 'accepted') installed = true
  notify()
}

/** O manifesto entra só nas telas do administrador: quem abre um link compartilhado não recebe oferta de instalação */
export function useManifest() {
  useEffect(() => {
    const link = document.createElement('link')
    link.rel = 'manifest'
    link.href = '/manifest.json'
    document.head.append(link)
    return () => link.remove()
  }, [])
}
