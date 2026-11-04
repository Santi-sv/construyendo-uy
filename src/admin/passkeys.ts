import { browserSupportsWebAuthn } from '@simplewebauthn/browser'

export const supportsPasskeys = () => window.isSecureContext && browserSupportsWebAuthn()
export function passkeyError(value: unknown, action: 'login' | 'register') {
  if (value instanceof Error) {
    if (value.name === 'NotAllowedError' || value.name === 'AbortError') return action === 'login'
      ? 'El acceso se canceló o no se encontró una llave. Podés volver a intentar o ingresar con el código.'
      : 'La activación se canceló o no terminó. Podés volver a intentarlo.'
    if (value.name === 'InvalidStateError') return 'Este dispositivo ya tiene una de las llaves habilitadas. Usala para ingresar.'
    if (value.name === 'SecurityError') return 'Abrí el panel en Safari desde https://construyendo.uy/admin.html para usar tu llave.'
    if (value.name === 'NotSupportedError' || value.name === 'ConstraintError') return 'Este navegador no pudo usar una llave de acceso. Probá en Safari actualizado o ingresá con el código.'
    return value.message
  }
  return 'No pudimos completar el acceso. Intentá nuevamente.'
}
