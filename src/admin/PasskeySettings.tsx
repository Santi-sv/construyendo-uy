import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { startRegistration } from '@simplewebauthn/browser'
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser'
import { AdminError, adminRequest } from './api'
import { passkeyError, supportsPasskeys } from './passkeys'

type Passkey = { id: string; label: string; createdAt: string; lastUsedAt: string | null; current: boolean }
type KeyList = { passkeys: Passkey[]; maximumKeys: number }
export type Registration = { options: PublicKeyCredentialCreationOptionsJSON; flowId: string }
export type RegistrationDraft = { csrf: string; label: string; registration: Registration }
export function FaceAccessIcon({ size = 24 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3" /><path d="M8 9v2m8-2v2m-4-2v5h-1m-3 2c2.5 2 5.5 2 8 0" /></svg>
}
const date = (value: string) => new Intl.DateTimeFormat('es-UY', { dateStyle: 'short' }).format(new Date(value))
export default function PasskeySettings({ csrf, disabled, onSessionEnded, initialRegistration, onRegistrationFinished }: { csrf: string; disabled: boolean; onSessionEnded: (message: string) => void; initialRegistration?: RegistrationDraft | null; onRegistrationFinished: () => void }) {
  const [data, setData] = useState<KeyList | null>(null)
  const [label, setLabel] = useState('')
  const [code, setCode] = useState('')
  const [prepared, setPrepared] = useState<Registration | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const createButton = useRef<HTMLButtonElement>(null)
  const supported = supportsPasskeys()
  function failure(value: unknown) {
    if (value instanceof AdminError && value.status === 401 && value.message.startsWith('Ingresá')) { onSessionEnded(value.message); return }
    setError(passkeyError(value, 'register'))
  }
  useEffect(() => {
    let active = true
    const initial = initialRegistration?.csrf === csrf ? initialRegistration : null
    setPrepared(initial?.registration || null); setCode(''); setData(null)
    if (initial) setLabel(initial.label)
    adminRequest<KeyList>('passkeys').then(value => { if (active) setData(value) }).catch(value => { if (active) setError(passkeyError(value, 'register')) })
    return () => { active = false }
  }, [csrf])
  useEffect(() => {
    if (!prepared) return
    const frame = requestAnimationFrame(() => createButton.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [prepared])
  async function prepare(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try { setPrepared(await adminRequest<Registration>('passkeys/register/options', csrf, { label, currentCode: code })); setCode('') } catch (value) { failure(value) } finally { setBusy(false) }
  }
  async function register() {
    if (!prepared) return
    setBusy(true); setError(''); setNotice('')
    try {
      // Se inicia desde este clic, sin una solicitud previa que pierda el gesto en Safari.
      const response = await startRegistration({ optionsJSON: prepared.options })
      setData(await adminRequest<KeyList>('passkeys/register/verify', csrf, { flowId: prepared.flowId, response }))
      setLabel(''); setNotice('Llave activada. La próxima vez elegí «Entrar con Face ID» en el panel.')
    } catch (value) { failure(value) } finally { setPrepared(null); setBusy(false); onRegistrationFinished() }
  }
  async function revoke(key: Passkey) {
    if (!window.confirm(`¿Revocar «${key.label}»? Dejará de permitir el ingreso y cerrará las sesiones que usen esa llave. El código seguirá funcionando.`)) return
    setBusy(true); setError(''); setNotice(''); setPrepared(null)
    try {
      const next = await adminRequest<KeyList & { currentKeyRevoked: boolean }>('passkeys/revoke', csrf, { id: key.id })
      if (next.currentKeyRevoked) { onSessionEnded('Tu llave fue revocada. Ingresá con el código para continuar.'); return }
      setData(next); setNotice('Llave revocada. Los demás accesos siguen habilitados.')
    } catch (value) { failure(value) } finally { setBusy(false) }
  }
  return <section className="cms-passkeys" aria-labelledby="passkeys-title">
    <div className="cms-passkeys-heading"><span className="cms-settings-icon"><FaceAccessIcon size={28} /></span><div><span className="cms-kicker">UN ACCESO PARA CADA INTEGRANTE</span><h2 id="passkeys-title">Entrá con Face ID.</h2><p>Cada uno activa su propia llave en su iPhone. También sirve con Touch ID o el desbloqueo seguro del dispositivo.</p></div></div>
    <div className="cms-passkeys-columns"><div>
      <p className="cms-passkeys-instructions">En cada iPhone, ingresen una vez con el código y creen una llave con un nombre distinto: <strong>iPhone 1</strong> e <strong>iPhone 2</strong>, por ejemplo.</p>
      {!supported ? <p className="cms-alert cms-alert--error">Este navegador no admite llaves de acceso. Abrí el panel en Safari actualizado en tu iPhone. Podés seguir usando el código.</p> : prepared ? <div className="cms-passkeys-ready"><span className="cms-kicker">ÚLTIMO PASO · CONFIRMAR EN TU IPHONE</span><p role="status">Código verificado. Ahora creá el acceso <strong>{label.trim()}</strong> y confirmá con Face ID en tu iPhone.</p><button type="button" className="cms-button cms-button--dark" ref={createButton} disabled={busy || disabled} onClick={register}><FaceAccessIcon size={20} />{busy ? 'Esperando confirmación…' : 'Crear mi acceso con Face ID'}</button><button type="button" className="cms-button cms-button--ghost" disabled={busy || disabled} onClick={() => { setPrepared(null); onRegistrationFinished() }}>Cancelar</button></div> : <form onSubmit={prepare}>
        <label className="cms-field">Nombre de este acceso<input value={label} onChange={event => setLabel(event.target.value)} placeholder="Ej.: iPhone 1" autoComplete="off" minLength={2} maxLength={48} required disabled={busy || disabled} /></label>
        <label className="cms-field">Código actual del equipo<input type="password" autoComplete="current-password" value={code} onChange={event => setCode(event.target.value)} minLength={14} maxLength={128} required disabled={busy || disabled} /></label>
        <button type="submit" className="cms-button cms-button--gold" disabled={!data || busy || disabled || data.passkeys.length >= data.maximumKeys}>{busy ? 'Verificando código…' : 'Preparar mi llave de acceso'}</button>
      </form>}
      <p className="cms-help">El rostro y las huellas no se envían a la web. Apple puede sincronizar la llave con los dispositivos de la misma cuenta de iCloud.</p>
    </div><div className="cms-passkey-list"><h3>Accesos habilitados {data && <span>{data.passkeys.length}</span>}</h3>{!data ? <p role="status">Cargando accesos…</p> : data.passkeys.length === 0 ? <p>Todavía no hay llaves activadas. El código compartido sigue disponible para los dos.</p> : <ul>{data.passkeys.map(key => <li key={key.id}><FaceAccessIcon size={22} /><div><strong>{key.label}{key.current && <span>En uso</span>}</strong><small>{key.lastUsedAt ? `Último acceso: ${date(key.lastUsedAt)}` : `Activada: ${date(key.createdAt)}`}</small></div><button type="button" disabled={busy || disabled} aria-label={`Revocar llave ${key.label}`} onClick={() => revoke(key)}>Revocar</button></li>)}</ul>}<p className="cms-help">Si se pierde un iPhone, revocá su llave desde acá. El otro integrante conserva su acceso.</p></div></div>
    {error && <p role="alert" className="cms-alert cms-alert--error">{error}</p>}{notice && <p role="status" className="cms-alert cms-alert--success">{notice}</p>}
  </section>
}
