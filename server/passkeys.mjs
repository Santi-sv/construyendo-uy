import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server'
import { consumeLimit, createSession, digest, getCredential, randomToken, verifyCode } from './auth.mjs'

const lifetime = 5 * 60_000
const maximumKeys = 10
const algorithms = [-7] // ES256, compatible con las llaves de acceso de Apple.
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const decode = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), character => character.charCodeAt(0))
export class PasskeyError extends Error {
  constructor(status, message, headers = {}) { super(message); this.status = status; this.headers = headers }
}
const fail = (status, message, headers) => { throw new PasskeyError(status, message, headers) }
function relyingParty(request, env) {
  const site = new URL(env.DEV_MODE ? env.ADMIN_ORIGIN : env.PUBLIC_SITE_URL)
  if (request.headers.get('origin') !== site.origin) fail(403, 'Abrí el panel desde construyendo.uy para usar tu llave de acceso.')
  if (site.protocol !== 'https:' && !env.DEV_MODE) fail(503, 'La llave de acceso requiere una conexión HTTPS.')
  return { origin: site.origin, rpID: site.hostname }
}
async function limit(env, action, maximum) {
  const retry = await consumeLimit(env, `passkey-limit:${action}:${await digest(env.CLIENT_IP || 'unknown')}`, maximum, 15 * 60_000)
  if (retry) fail(429, 'Demasiados intentos. Esperá unos minutos y volvé a intentar.', { 'Retry-After': String(retry) })
  const globalRetry = await consumeLimit(env, `passkey-global:${action}`, 120, 60_000)
  if (globalRetry) fail(429, 'Esperá un momento e intentá nuevamente.', { 'Retry-After': String(globalRetry) })
}
async function keys(env, version) {
  const raw = await env.STORE.get(`passkeys:${version}`)
  const saved = raw ? JSON.parse(raw) : null
  return { raw, value: saved?.version === version ? saved : { version, items: [] } }
}
async function updateKeys(env, version, operation) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const previous = await keys(env, version)
    const next = { ...previous.value, items: operation(previous.value.items) }
    const saved = previous.raw === null
      ? await env.STORE.create(`passkeys:${version}`, JSON.stringify(next))
      : await env.STORE.cas(`passkeys:${version}`, previous.raw, JSON.stringify(next))
    if (saved) return next
  }
  fail(409, 'Las llaves cambiaron en otra sesión. Actualizá el panel e intentá nuevamente.')
}
function summary(state, session) {
  return { passkeys: state.items.map(({ id, label, createdAt, lastUsedAt }) => ({ id, label, createdAt, lastUsedAt, current: session?.passkeyId === id })), maximumKeys }
}
async function challenge(env, data) {
  const flowId = randomToken()
  const expiresAt = Date.now() + lifetime
  await env.STORE.create(`passkey-challenge:${flowId}`, JSON.stringify({ ...data, expiresAt }), expiresAt)
  return flowId
}
async function consumeChallenge(request, env, input, kind, session) {
  const rp = relyingParty(request, env)
  if (typeof input?.flowId !== 'string' || !/^[a-f0-9]{64}$/.test(input.flowId)) fail(400, 'La solicitud venció. Volvé a iniciar el acceso.')
  const key = `passkey-challenge:${input.flowId}`
  const raw = await env.STORE.get(key)
  const saved = raw ? JSON.parse(raw) : null
  const credential = await getCredential(env)
  if (!saved || saved.used || saved.expiresAt <= Date.now() || saved.kind !== kind || saved.origin !== rp.origin || saved.rpID !== rp.rpID || saved.version !== credential?.value.version || (session && saved.sessionKey !== session.key)) fail(400, 'La solicitud venció. Volvé a iniciar el acceso.')
  // Una única verificación puede reclamar cada desafío, incluso entre Workers concurrentes.
  if (!await env.STORE.cas(key, raw, JSON.stringify({ used: true }), saved.expiresAt)) fail(400, 'Esta solicitud ya fue utilizada. Volvé a iniciar el acceso.')
  try {
    const client = JSON.parse(new TextDecoder().decode(decode(input.response.response.clientDataJSON)))
    if ((client.crossOrigin !== undefined && client.crossOrigin !== false) || client.topOrigin !== undefined) throw new Error('Frame no autorizado')
  } catch { fail(400, 'No pudimos verificar la llave de acceso. Volvé a intentar desde el panel.') }
  return saved
}

export async function passkeyLoginOptions(request, env) {
  const rp = relyingParty(request, env)
  await limit(env, 'login-options', 20)
  const credential = await getCredential(env)
  if (!credential) fail(503, 'El acceso todavía no fue configurado por el responsable del sitio.')
  // No se publica la lista ni los identificadores de las llaves del equipo.
  const options = await generateAuthenticationOptions({ rpID: rp.rpID, userVerification: 'required', timeout: 90_000 })
  const flowId = await challenge(env, { ...rp, kind: 'login', version: credential.value.version, challenge: options.challenge })
  return { options, flowId }
}
export async function passkeyLoginVerify(request, env, input) {
  await limit(env, 'login-verify', 10)
  const saved = await consumeChallenge(request, env, input, 'login')
  const { value } = await keys(env, saved.version)
  const item = value.items.find(item => item.credential.id === input.response?.id)
  if (!item || input.response?.response?.userHandle !== item.userID) fail(401, 'Esta llave no está habilitada. Ingresá con el código o activala desde Configuración.')
  let verification
  try {
    verification = await verifyAuthenticationResponse({ response: input.response, expectedChallenge: saved.challenge, expectedOrigin: saved.origin, expectedRPID: saved.rpID, credential: { ...item.credential, publicKey: decode(item.credential.publicKey) }, requireUserVerification: true })
  } catch { fail(401, 'No pudimos verificar tu llave de acceso. Volvé a intentar o usá el código.') }
  if (!verification.verified) fail(401, 'No pudimos verificar tu llave de acceso.')
  if ((await getCredential(env))?.value.version !== saved.version) fail(401, 'El acceso cambió. Ingresá con el código actualizado.')
  await updateKeys(env, saved.version, items => {
    const current = items.find(key => key.id === item.id)
    if (!current || current.credential.counter !== item.credential.counter) fail(401, 'La llave cambió. Volvé a iniciar el acceso.')
    return items.map(key => key.id !== item.id ? key : { ...key, credential: { ...key.credential, counter: verification.authenticationInfo.newCounter }, lastUsedAt: new Date().toISOString() })
  })
  return createSession(env, saved.version, request, { passkeyId: item.id })
}
export async function listPasskeys(env, session) {
  return summary((await keys(env, session.version)).value, session)
}
export async function passkeyRegistrationOptions(request, env, session, input) {
  const rp = relyingParty(request, env)
  await limit(env, 'register', 5)
  if (!await verifyCode(input?.currentCode, session.credential.value)) fail(401, 'El código actual no es correcto.')
  const label = typeof input?.label === 'string' ? input.label.trim() : ''
  if (label.length < 2 || label.length > 48 || /[\u0000-\u001f\u007f]/.test(label)) fail(400, 'Escribí un nombre de entre 2 y 48 caracteres para reconocer este acceso.')
  const { value } = await keys(env, session.version)
  if (value.items.length >= maximumKeys) fail(409, 'Se alcanzó el límite de llaves. Revocá una antes de agregar otra.')
  if (value.items.some(item => item.label.toLocaleLowerCase('es') === label.toLocaleLowerCase('es'))) fail(409, 'Ese nombre ya está en uso. Elegí otro para distinguir los accesos.')
  // Cada alta tiene una identidad opaca propia: dos iPhones pueden revocarse por separado.
  const options = await generateRegistrationOptions({ rpName: 'ConstruYENDO', rpID: rp.rpID, userName: `ConstruYENDO · ${label}`, userDisplayName: `ConstruYENDO · ${label}`, attestationType: 'none', timeout: 90_000, supportedAlgorithmIDs: algorithms, preferredAuthenticatorType: 'localDevice', authenticatorSelection: { residentKey: 'required', userVerification: 'required', authenticatorAttachment: 'platform' }, excludeCredentials: value.items.map(item => ({ id: item.credential.id, transports: item.credential.transports })) })
  const flowId = await challenge(env, { ...rp, kind: 'register', version: session.version, sessionKey: session.key, label, userID: options.user.id, challenge: options.challenge })
  return { options, flowId }
}
export async function passkeyRegistrationVerify(request, env, session, input) {
  const saved = await consumeChallenge(request, env, input, 'register', session)
  let verification
  try {
    verification = await verifyRegistrationResponse({ response: input.response, expectedChallenge: saved.challenge, expectedOrigin: saved.origin, expectedRPID: saved.rpID, requireUserVerification: true, requireUserPresence: true, supportedAlgorithmIDs: algorithms })
  } catch { fail(400, 'No pudimos activar la llave. Volvé a intentar y confirmá el acceso en tu iPhone.') }
  if (!verification.verified) fail(400, 'No pudimos activar la llave de acceso.')
  if ((await getCredential(env))?.value.version !== saved.version) fail(401, 'El acceso cambió. Ingresá con el código actualizado.')
  const { credential } = verification.registrationInfo
  const item = { id: crypto.randomUUID(), label: saved.label, userID: saved.userID, createdAt: new Date().toISOString(), lastUsedAt: null, credential: { id: credential.id, publicKey: encode(credential.publicKey), counter: credential.counter, transports: credential.transports?.filter(value => ['internal', 'hybrid'].includes(value)) || ['internal'] } }
  const state = await updateKeys(env, saved.version, items => {
    if (items.length >= maximumKeys) fail(409, 'Se alcanzó el límite de llaves de acceso.')
    if (items.some(key => key.credential.id === item.credential.id || key.label.toLocaleLowerCase('es') === saved.label.toLocaleLowerCase('es'))) fail(409, 'Esta llave o su nombre ya están registrados.')
    return [...items, item]
  })
  return summary(state, session)
}
export async function revokePasskey(env, session, input) {
  if (typeof input?.id !== 'string') fail(400, 'Elegí la llave que querés revocar.')
  const state = await updateKeys(env, session.version, items => {
    if (!items.some(item => item.id === input.id)) fail(404, 'Esta llave ya no está habilitada.')
    return items.filter(item => item.id !== input.id)
  })
  return { ...summary(state, session), currentKeyRevoked: session.passkeyId === input.id }
}
