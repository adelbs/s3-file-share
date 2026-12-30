import { useState } from 'react'
import { MonitorDown } from 'lucide-react'
import { dismissInstall, promptInstall, useInstallDismissed, useInstallMethod, type InstallMethod } from '../lib/install.ts'
import { Modal } from './Modal.tsx'

const steps: Record<'ios' | 'android' | 'mac-safari', string[]> = {
  ios: ['Toque em Compartilhar, no navegador.', 'Escolha "Adicionar à Tela de Início".', 'Toque em Adicionar e abra pelo ícone Compartilhar.'],
  android: ['Abra o menu do navegador (⋮).', 'Escolha "Instalar app" ou "Adicionar à tela inicial".', 'Confirme e abra pelo ícone Compartilhar.'],
  'mac-safari': ['No menu Arquivo do Safari, escolha "Adicionar ao Dock".', 'Confirme em Adicionar e abra pelo Dock.'],
}

/** Pedido do navegador, quando existe, ou o passo a passo */
function useInstall(method: InstallMethod) {
  const [showing, setShowing] = useState(false)
  return {
    start: () => (method === 'prompt' ? void promptInstall() : setShowing(true)),
    dialog: showing && method && method !== 'prompt' && (
      <Modal title="Instalar o app" onClose={() => setShowing(false)}>
        <ol className="list-decimal space-y-2 pl-5 text-sm">{steps[method].map(s => <li key={s}>{s}</li>)}</ol>
        <div className="mt-6 flex justify-end"><button type="button" className="btn" onClick={() => setShowing(false)}>Entendi</button></div>
      </Modal>
    ),
  }
}

/** Convite na tela de login: no iPhone, o app instalado pede login de novo */
export function InstallOffer() {
  const method = useInstallMethod()
  const dismissed = useInstallDismissed()
  const { start, dialog } = useInstall(method)
  if (!method || dismissed) return null
  return (
    <section aria-label="Instalar o app" className="panel mt-4 p-6">
      <h2 className="text-sm font-semibold">Use como app neste aparelho</h2>
      <p className="mt-1 text-sm text-muted">Instale antes de entrar: assim você entra uma vez só.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={start}><MonitorDown className="size-4" /> {method === 'prompt' ? 'Instalar' : 'Como instalar'}</button>
        <button type="button" className="btn" onClick={dismissInstall}>Agora não</button>
      </div>
      {dialog}
    </section>
  )
}

/** Continua disponível depois de dispensar o convite; some com o app instalado */
export function InstallButton() {
  const method = useInstallMethod()
  const { start, dialog } = useInstall(method)
  if (!method) return null
  return (
    <>
      <button type="button" className="icon-btn" aria-label="Instalar o app" title="Instalar o app" onClick={start}><MonitorDown className="size-4.5" /></button>
      {dialog}
    </>
  )
}
