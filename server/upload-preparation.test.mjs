import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import ts from 'typescript'
import sharp from 'sharp'
import { handleApi, jpegInfo } from './api.mjs'
import { hashCode } from './auth.mjs'
import { localStore } from './local-store.mjs'

const source = await fs.readFile(new URL('../src/admin/jpeg.ts', import.meta.url), 'utf8')
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { stripJpegMetadata } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`)
const seed = JSON.parse(await fs.readFile(new URL('./seed.json', import.meta.url), 'utf8'))
function segment(marker, payload) {
  const body = Buffer.from(payload)
  const header = Buffer.from([0xff, marker, 0, 0]); header.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([header, body])
}
const withMetadata = jpeg => Buffer.concat([jpeg.subarray(0, 2), segment(0xe1, 'Exif\0\0datos de orientación del codificador'), segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0XMP privado'), segment(0xed, 'Photoshop 3.0\0IPTC privado'), segment(0xfe, 'Comentario privado'), jpeg.subarray(2)])
const picture = progressive => sharp({ create: { width: 96, height: 64, channels: 3, background: '#bfa17d' } }).jpeg({ progressive }).toBuffer()

test('el JPEG exportado con metadatos reproduce el rechazo; la limpieza conserva todos los bytes de imagen', async () => {
  for (const progressive of [false, true]) {
    const clean = await picture(progressive)
    const encoded = withMetadata(clean)
    const original = Buffer.from(encoded)
    assert.throws(() => jpegInfo(encoded, 2000), /La imagen debe procesarse antes de cargarla/)
    const normalized = Buffer.from(stripJpegMetadata(encoded))
    assert.deepEqual(normalized, clean, 'se quitan solo los segmentos de metadatos, sin recomprimir los píxeles')
    assert.deepEqual(encoded, original, 'no se modifica el archivo recibido')
    assert.deepEqual(jpegInfo(normalized, 2000), { width: 96, height: 64 })
    assert.deepEqual(await sharp(normalized).raw().toBuffer(), await sharp(clean).raw().toBuffer())
    assert.deepEqual(Buffer.from(stripJpegMetadata(clean)), clean, 'los JPEG que ya eran válidos siguen siendo idénticos')
  }
})

test('conserva los perfiles ICC y no confunde los bytes escapados del escaneo con etiquetas', async () => {
  const clean = await picture(false)
  const icc = segment(0xe2, 'ICC_PROFILE\0\x01\x01perfil de color')
  const withColor = Buffer.concat([clean.subarray(0, 2), icc, clean.subarray(2)])
  assert.deepEqual(Buffer.from(stripJpegMetadata(withMetadata(withColor))), withColor)
  const scan = Buffer.from([0xff, 0xda, 0, 2, 12, 0xff, 0, 0xe1, 0xff, 0, 0xed, 0xff, 0xd9])
  const encoded = Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe1, 'Exif\0\0privado'), scan])
  assert.deepEqual(Buffer.from(stripJpegMetadata(encoded)), Buffer.concat([Buffer.from([0xff, 0xd8]), scan]))
})

test('rechaza datos que no son JPEG, segmentos truncados y ausencia del escaneo o cierre', async () => {
  const clean = await picture(false)
  for (const malformed of [new Uint8Array(), Buffer.from('PNG'), clean.subarray(0, -2), Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2, 0xff, 0xd9]), Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 1, 0xff, 0xd9]), Buffer.from([0xff, 0xd8, 0xff, 0xd9])]) assert.throws(() => stripJpegMetadata(malformed), /JPEG válida/)
})

test('la carga normalizada entra con la validación estricta y permanece privada hasta publicar', async context => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cy-upload-preparation-'))
  context.after(() => fs.rm(directory, { recursive: true, force: true }))
  const storage = await localStore(directory)
  const origin = 'https://cms.example.test'
  const code = 'Prueba temporal de carga de fotos 2026'
  const env = { ...storage, ADMIN_ORIGIN: origin, PUBLIC_SITE_URL: 'https://construyendo.uy/', SEED: seed, CLIENT_IP: 'upload-test', DEV_MODE: false }
  await env.STORE.create('credential', JSON.stringify(await hashCode(code)))
  const login = await handleApi(new Request(`${origin}/api/admin/login`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }), env)
  assert.equal(login.status, 200)
  const { csrf } = await login.json()
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const encoded = withMetadata(await picture(false))
  async function upload(bytes) {
    const form = new FormData()
    for (const size of ['small', 'large']) form.append(size, new Blob([bytes], { type: 'image/jpeg' }), `${size}.jpg`)
    return handleApi(new Request(`${origin}/api/admin/media`, { method: 'POST', headers: { Origin: origin, Cookie: cookie, 'X-CSRF-Token': csrf }, body: form }), env)
  }
  assert.equal((await upload(encoded)).status, 415)
  const uploaded = await upload(stripJpegMetadata(encoded))
  assert.equal(uploaded.status, 201)
  const data = await uploaded.json()
  assert.deepEqual(jpegInfo(await storage.FILES.get(`${data.id}/large.jpg`), 2000), { width: 96, height: 64 })
  const publicImage = await handleApi(new Request(`${origin}/media/${data.id}/large.jpg`), env)
  assert.equal(publicImage.status, 404, 'la foto de prueba no se publica automáticamente')
})
