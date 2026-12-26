import { useEffect, useRef, type ReactNode } from 'react'

export function Modal({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }}
      className="max-h-[92dvh] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line bg-surface p-6 text-ink">
      <h2 className="mb-4 text-lg font-semibold">{title}</h2>
      {children}
    </dialog>
  )
}

export function ConfirmModal({ title, text, action, onConfirm, onClose, error, busy }: {
  title: string; text: ReactNode; action: string; onConfirm(): void; onClose(): void; error?: string; busy?: boolean
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="break-words text-sm text-muted">{text}</p>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className="btn" onClick={onClose}>Cancelar</button>
        <button type="button" className="btn border-danger text-danger" disabled={busy} onClick={onConfirm}>{action}</button>
      </div>
    </Modal>
  )
}
