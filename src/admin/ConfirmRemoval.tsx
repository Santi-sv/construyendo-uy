import { useEffect, useId, useRef } from 'react'
export function ConfirmRemoval({ title, description, action = 'Mover a la papelera', onConfirm, onCancel }: { title: string; description: string; action?: string; onConfirm: () => void; onCancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="cms-dialog cms-confirm" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} onClose={event => { event.stopPropagation(); const value = dialog.current?.returnValue; if (dialog.current) dialog.current.returnValue = ''; if (value === 'confirm') onConfirm(); else onCancel() }}>
    <form method="dialog"><h1 id={`${id}-title`}>{title}</h1><p id={`${id}-description`}>{description}</p><div className="cms-dialog-actions"><button className="cms-button cms-button--outline" value="cancel" autoFocus>Cancelar</button><button className="cms-button cms-button--danger" value="confirm">{action}</button></div></form>
  </dialog>
}
