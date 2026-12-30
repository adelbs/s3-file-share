import { useState, type FormEvent } from 'react'
import { InstallOffer } from '../components/InstallOffer.tsx'
import { api, session } from '../lib/api.ts'

export function LoginView({ onLogin }: { onLogin(): void }) {
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function run(task: () => Promise<void>) {
    setLoading(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError((e as Error).message)
      setCode('')
    } finally {
      setLoading(false)
    }
  }
  const sendCode = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      await api('POST', '/auth/request-otp', { email })
      setStep('code')
    })
  }
  const verify = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      const { token } = await api<{ token: string }>('POST', '/auth/verify-otp', { email, code })
      session.set(token)
      onLogin()
    })
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <form onSubmit={step === 'email' ? sendCode : verify} className="panel space-y-5 p-6">
        <div>
          <h1 className="text-xl font-semibold">{step === 'email' ? 'Entrar' : 'Confira seu e-mail'}</h1>
          <p className="mt-1 text-sm text-muted">
            {step === 'email'
              ? 'Enviaremos um código de acesso para o seu e-mail.'
              : <>Se <strong className="break-all text-ink">{email}</strong> for de um administrador, o código de 6 dígitos chega em instantes.</>}
          </p>
        </div>
        {step === 'email' ? (
          <div>
            <label htmlFor="email" className="label">E-mail</label>
            <input id="email" type="email" className="field" autoComplete="email" autoFocus required value={email} onChange={e => setEmail(e.target.value)} />
          </div>
        ) : (
          <div>
            <label htmlFor="code" className="label">Código</label>
            <input id="code" key="code" className="field font-mono text-xl! tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" autoFocus required
              pattern="\d{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
            <p className="mt-2 text-xs text-muted">Não chegou? Veja o spam e confira o e-mail digitado. Depois de 1 minuto, dá para pedir outro.</p>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button type="submit" className="btn btn-primary w-full" disabled={loading}>{step === 'email' ? 'Enviar código' : 'Entrar'}</button>
        {step === 'code' && (
          <button type="button" className="btn w-full" onClick={() => { setStep('email'); setCode(''); setError('') }}>Trocar e-mail ou pedir outro código</button>
        )}
      </form>
      <InstallOffer />
    </main>
  )
}
