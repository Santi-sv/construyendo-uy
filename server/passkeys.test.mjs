import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { isoCBOR } from '@simplewebauthn/server/helpers'
import { handleApi } from './api.mjs'
import { hashCode } from './auth.mjs'
import { localStore } from './local-store.mjs'

const service = 'https://cms.example.test'
const site = 'https://construyendo.uy'
const code = 'Frase de ensayo para el equipo 2026'
const seed = JSON.parse(await fs.readFile(new URL('./seed.json', import.meta.url), 'utf8'))
const hash = value => createHash('sha256').update(value).digest()
const encoded = value => Buffer.from(value).toString('base64url')
function authenticator() {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = pair.publicKey.export({ format: 'jwk' })
  const publicKey = isoCBOR.encode(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]))
  const id = randomBytes(32)
  const counter = number => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(number); return bytes }
  return {
    id: encoded(id),
    register(options, overrides = {}) {
      const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin: site, crossOrigin: false, ...overrides.client }))
      const authData = Buffer.concat([hash(overrides.rpID || 'construyendo.uy'), Buffer.from([overrides.flags ?? 0x45]), counter(0), Buffer.alloc(16), Buffer.from([0, id.length]), id, publicKey])
      return { id: encoded(id), rawId: encoded(id), type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: {}, response: { clientDataJSON: encoded(clientDataJSON), attestationObject: encoded(isoCBOR.encode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))), transports: ['internal'] } }
    },
    login(options, userHandle, overrides = {}) {
      const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin: site, crossOrigin: false, ...overrides.client }))
      const authData = Buffer.concat([hash(overrides.rpID || 'construyendo.uy'), Buffer.from([overrides.flags ?? 0x05]), counter(overrides.counter ?? 0)])
      const signature = sign('sha256', Buffer.concat([authData, hash(clientDataJSON)]), pair.privateKey)
      if (overrides.invalidSignature) signature[signature.length - 1] ^= 1
      return { id: encoded(id), rawId: encoded(id), type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: {}, response: { clientDataJSON: encoded(clientDataJSON), authenticatorData: encoded(authData), signature: encoded(signature), userHandle } }
    },
  }
}
async function fixture(context) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cy-passkeys-test-'))
  context.after(() => fs.rm(directory, { recursive: true, force: true }))
  const env = { ...await localStore(directory), SEED: seed, ADMIN_ORIGIN: service, PUBLIC_SITE_URL: `${site}/`, CLIENT_IP: 'test-client', DEV_MODE: false }
  await env.STORE.create('credential', JSON.stringify(await hashCode(code)))
  async function call(route, { body, session, origin = site, csrf = true, method = body === undefined ? 'GET' : 'POST' } = {}) {
    return handleApi(new Request(`${service}/api/admin/${route}`, { method, headers: { Origin: origin, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(session ? { Authorization: `Bearer ${session.sessionToken}`, ...(csrf ? { 'X-CSRF-Token': session.csrf } : {}) } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env)
  }
  const session = await (await call('login', { body: { code } })).json()
  async function register(label, device = authenticator()) {
    const optionsResponse = await call('passkeys/register/options', { session, body: { label, currentCode: code } })
    assert.equal(optionsResponse.status, 200, await optionsResponse.clone().text())
    const prepared = await optionsResponse.json()
    const response = await call('passkeys/register/verify', { session, body: { flowId: prepared.flowId, response: device.register(prepared.options) } })
    assert.equal(response.status, 200, await response.clone().text())
    const registered = await response.json()
    return { device, userHandle: prepared.options.user.id, key: registered.passkeys.find(key => key.label === label) }
  }
  async function login(key, overrides = {}) {
    const prepared = await (await call('passkeys/login/options', { body: {} })).json()
    return call('passkeys/login/verify', { body: { flowId: prepared.flowId, response: key.device.login(prepared.options, key.userHandle, overrides) } })
  }
  return { env, call, session, register, login, directory }
}

test('alta protegida por sesión, CSRF, código y origen; la autenticación exige verificación local', async context => {
  const { call, session } = await fixture(context)
  for (const route of ['passkeys', 'passkeys/register/options', 'passkeys/register/verify', 'passkeys/revoke']) assert.equal((await call(route, route === 'passkeys' ? {} : { body: {} })).status, 401)
  assert.equal((await call('passkeys/register/options', { session, csrf: false, body: { label: 'iPhone 1', currentCode: code } })).status, 403)
  assert.equal((await call('passkeys/register/options', { session, body: { label: 'iPhone 1', currentCode: 'incorrecto' } })).status, 401)
  assert.equal((await call('passkeys/login/options', { origin: 'https://ajeno.example', body: {} })).status, 403)
  assert.equal((await call('passkeys/login/options', { origin: service, body: {} })).status, 403)
  const prepared = await (await call('passkeys/register/options', { session, body: { label: 'iPhone 1', currentCode: code } })).json()
  assert.equal(prepared.options.rp.id, 'construyendo.uy')
  assert.equal(prepared.options.attestation, 'none')
  assert.equal(prepared.options.authenticatorSelection.userVerification, 'required')
  assert.equal(prepared.options.authenticatorSelection.residentKey, 'required')
  assert.equal(prepared.options.authenticatorSelection.authenticatorAttachment, 'platform')
  const login = await (await call('passkeys/login/options', { body: {} })).json()
  assert.equal(login.options.rpId, 'construyendo.uy')
  assert.equal(login.options.userVerification, 'required')
  assert.equal(login.options.allowCredentials?.length || 0, 0)
  assert.equal((await call('passkeys/register/verify', { session, body: { flowId: prepared.flowId, response: authenticator().register(prepared.options, { flags: 0x41 }) } })).status, 400)
})

test('dos iPhones distintos entran con firmas reales y se revocan por separado sin afectar al código', async context => {
  const { call, session, register, login, directory } = await fixture(context)
  const a = await register('iPhone 1'); const b = await register('iPhone 2')
  assert.notEqual(a.userHandle, b.userHandle)
  const keys = await (await call('passkeys', { session })).json()
  assert.equal(keys.passkeys.length, 2)
  assert.ok(!JSON.stringify(keys).includes(a.device.id))
  assert.ok(!JSON.stringify(keys).includes('publicKey'))
  const first = await login(a); assert.equal(first.status, 200)
  const firstSession = await first.json()
  const second = await login(b); assert.equal(second.status, 200)
  const secondSession = await second.json()
  assert.equal((await call('content', { session: firstSession })).status, 200)
  assert.equal((await call('content', { session: secondSession })).status, 200)
  assert.equal((await login(b)).status, 200, 'los contadores cero de iCloud permiten usos sucesivos con desafíos nuevos')
  const ownKeys = await (await call('passkeys', { session: firstSession })).json()
  assert.ok(ownKeys.passkeys.find(key => key.id === a.key.id).current)
  const revoked = await call('passkeys/revoke', { session, body: { id: a.key.id } }); assert.equal(revoked.status, 200)
  assert.equal((await call('content', { session: firstSession })).status, 401)
  assert.equal((await call('content', { session: secondSession })).status, 200)
  assert.equal((await login(a)).status, 401)
  assert.equal((await call('login', { body: { code } })).status, 200)
  const privateRecords = await fs.readFile(path.join(directory, 'private-state.json'), 'utf8')
  assert.ok(!privateRecords.includes(code)); assert.ok(!privateRecords.includes('PRIVATE KEY'))
})

test('rechaza firmas falsas, origen o dominio falsos, identificación ajena y falta de presencia o verificación', async context => {
  const { call, session, register, login } = await fixture(context)
  const key = await register('iPhone 1')
  for (const overrides of [{ invalidSignature: true }, { flags: 0x01 }, { flags: 0x04 }, { rpID: 'ajeno.example' }, { client: { origin: 'https://ajeno.example' } }, { client: { challenge: 'incorrecto' } }, { client: { crossOrigin: true } }]) assert.ok([400, 401].includes((await login(key, overrides)).status), JSON.stringify(overrides))
  const prepared = await (await call('passkeys/login/options', { body: {} })).json()
  assert.equal((await call('passkeys/login/verify', { body: { flowId: prepared.flowId, response: key.device.login(prepared.options, encoded(randomBytes(32))) } })).status, 401)
  const registration = await (await call('passkeys/register/options', { session, body: { label: 'iPhone 2', currentCode: code } })).json()
  assert.equal((await call('passkeys/register/verify', { session, body: { flowId: registration.flowId, response: authenticator().register(registration.options, { client: { origin: 'https://ajeno.example' } }) } })).status, 400)
})

test('cada desafío vence y solo puede usarse una vez, también con verificaciones concurrentes', async context => {
  const { call, register, env } = await fixture(context)
  const key = await register('iPhone 1')
  const prepared = await (await call('passkeys/login/options', { body: {} })).json()
  const body = { flowId: prepared.flowId, response: key.device.login(prepared.options, key.userHandle) }
  const attempts = await Promise.all([call('passkeys/login/verify', { body }), call('passkeys/login/verify', { body })])
  assert.deepEqual(attempts.map(response => response.status).sort(), [200, 400])
  assert.equal((await call('passkeys/login/verify', { body })).status, 400)
  const expired = await (await call('passkeys/login/options', { body: {} })).json()
  const recordKey = `passkey-challenge:${expired.flowId}`
  const raw = await env.STORE.get(recordKey)
  await env.STORE.cas(recordKey, raw, JSON.stringify({ ...JSON.parse(raw), expiresAt: Date.now() - 1 }))
  assert.equal((await call('passkeys/login/verify', { body: { flowId: expired.flowId, response: key.device.login(expired.options, key.userHandle) } })).status, 400)
})

test('no admite altas desde otra sesión ni claves o nombres duplicados', async context => {
  const { call, session, register } = await fixture(context)
  const a = await register('iPhone 1')
  assert.equal((await call('passkeys/register/options', { session, body: { label: 'IPHONE 1', currentCode: code } })).status, 409)
  const prepared = await (await call('passkeys/register/options', { session, body: { label: 'iPhone 2', currentCode: code } })).json()
  const other = await (await call('login', { body: { code } })).json()
  assert.equal((await call('passkeys/register/verify', { session: other, body: { flowId: prepared.flowId, response: authenticator().register(prepared.options) } })).status, 400)
  assert.equal((await call('passkeys/register/verify', { session, body: { flowId: prepared.flowId, response: a.device.register(prepared.options) } })).status, 409)
})

test('cambiar el código invalida llaves, sesiones y desafíos previos; las nuevas altas usan otra generación', async context => {
  const { call, session, register, login } = await fixture(context)
  const key = await register('iPhone 1')
  const oldSession = await (await login(key)).json()
  const prepared = await (await call('passkeys/login/options', { body: {} })).json()
  const changed = await call('code', { session, body: { currentCode: code, newCode: 'Nueva frase de acceso del equipo' } })
  assert.equal(changed.status, 200)
  const next = await changed.json()
  assert.equal((await call('content', { session: oldSession })).status, 401)
  assert.equal((await call('passkeys/login/verify', { body: { flowId: prepared.flowId, response: key.device.login(prepared.options, key.userHandle) } })).status, 400)
  assert.equal((await login(key)).status, 401)
  assert.equal((await (await call('passkeys', { session: next })).json()).passkeys.length, 0)
  const registration = await call('passkeys/register/options', { session: next, body: { label: 'iPhone 1', currentCode: 'Nueva frase de acceso del equipo' } })
  assert.equal(registration.status, 200)
  const ready = await registration.json()
  assert.equal((await call('passkeys/register/verify', { session: next, body: { flowId: ready.flowId, response: authenticator().register(ready.options) } })).status, 200)
})

test('conserva los contadores y rechaza una firma con un contador reutilizado', async context => {
  const { register, login } = await fixture(context)
  const key = await register('iPhone 1')
  assert.equal((await login(key, { counter: 1 })).status, 200)
  assert.equal((await login(key, { counter: 1 })).status, 401)
  assert.equal((await login(key, { counter: 2 })).status, 200)
})

test('limita desafíos anónimos sin revelar las llaves registradas', async context => {
  const { call } = await fixture(context)
  for (let i = 0; i < 20; i++) assert.equal((await call('passkeys/login/options', { body: {} })).status, 200)
  const blocked = await call('passkeys/login/options', { body: {} })
  assert.equal(blocked.status, 429)
  assert.ok(Number(blocked.headers.get('retry-after')) > 0)
})
