import type { ManagedImage, ManagedPhoto, PhotoCategory } from '../lib/managedContent'
export type PreparedPhoto = { photo?: ManagedPhoto; uploaded?: { id: string; image: ManagedImage } }
// Conserva los IDs originales y archiva la portada cuando otra toma ocupa su lugar.
export function projectDraft(existing: ManagedPhoto | null, allPhotos: ManagedPhoto[], entries: PreparedPhoto[], details: { description: string; category: PhotoCategory; visible: boolean }, removed: ManagedPhoto[], createId = () => `foto-${crypto.randomUUID()}`): ManagedPhoto[] {
  if (!entries.length) throw new Error('El proyecto necesita una foto de portada.')
  const rootId = existing?.id || createId()
  const asset = (entry: PreparedPhoto) => ({ mediaId: entry.uploaded?.id || entry.photo?.mediaId || null, image: entry.uploaded?.image || entry.photo!.image, originalId: entry.uploaded || entry.photo?.mediaId ? undefined : entry.photo?.originalId || entry.photo?.id })
  const children = new Map(allPhotos.filter(photo => photo.detailOf === rootId).map(photo => [photo.id, { ...photo }]))
  for (const photo of removed) if (photo.id !== rootId && children.has(photo.id)) children.set(photo.id, { ...children.get(photo.id)!, deleted: true })
  if (existing && entries[0].photo?.id !== rootId) {
    const archiveId = entries[0].photo?.id || createId()
    children.set(archiveId, { ...existing, id: archiveId, detailOf: rootId, detailIds: undefined, visible: false, deleted: true, originalId: existing.mediaId ? undefined : existing.originalId || rootId })
  }
  for (const [index, entry] of entries.slice(1).entries()) {
    const id = entry.photo?.id || createId()
    children.set(id, { ...entry.photo, ...asset(entry), id, category: details.category, description: entry.photo?.description || `${details.description.slice(0, 160)} · Foto ${index + 2}`, visible: false, deleted: false, detailOf: rootId, detailIds: undefined })
  }
  const normalizedChildren = [...children.values()].map(photo => ({ ...photo, category: details.category }))
  const root: ManagedPhoto = { ...existing, ...asset(entries[0]), description: details.description, category: details.category, visible: details.visible, id: rootId, deleted: false, detailOf: undefined, detailIds: normalizedChildren.map(photo => photo.id) }
  return [root, ...normalizedChildren]
}
