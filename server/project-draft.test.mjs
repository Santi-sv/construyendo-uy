import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import ts from 'typescript'
const source = await fs.readFile(new URL('../src/admin/projectDraft.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } })
const { projectDraft } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)
const image = id => ({ small: `${id}-small.jpg`, large: `${id}-large.jpg`, width: 640, height: 480 })
const root = { id: 'piso-nivelacion-vista', category: 'pisos', description: 'Piso', visible: true, mediaId: null, image: image('cover'), detailIds: ['piso-nivelacion-detalle', 'foto-extra'] }
const detail = { id: 'piso-nivelacion-detalle', detailOf: root.id, category: 'pisos', description: 'Detalle', visible: false, mediaId: null, image: image('detail') }
const extra = { ...detail, id: 'foto-extra', mediaId: 'uuid-extra', image: image('extra') }
test('borrar portada promueve la siguiente y conserva ambas imágenes y los IDs originales en la papelera', () => {
  const original = structuredClone([root, detail, extra])
  const result = projectDraft(root, original, [{ photo: detail }, { photo: extra }], root, [root])
  assert.equal(result[0].id, root.id)
  assert.equal(result[0].originalId, detail.id)
  assert.deepEqual(result[0].image, detail.image)
  const archived = result.find(photo => photo.id === detail.id)
  assert.equal(archived.originalId, root.id); assert.equal(archived.deleted, true)
  assert.deepEqual(archived.image, root.image)
  assert.equal(result.find(photo => photo.id === extra.id).deleted, false)
  assert.deepEqual(original, [root, detail, extra])
})
test('quitar una toma conserva su referencia y permite añadir fotos sin resucitar las borradas', () => {
  const result = projectDraft(root, [root, detail, extra], [{ photo: root }, { uploaded: { id: 'new-media', image: image('new') } }], root, [detail, extra], () => 'foto-nueva')
  assert.equal(result.filter(photo => !photo.deleted).length, 2)
  assert.equal(result.find(photo => photo.id === detail.id).deleted, true)
  assert.deepEqual(result[0].detailIds, [detail.id, extra.id, 'foto-nueva'])
})
