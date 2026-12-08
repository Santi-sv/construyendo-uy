import { useEffect, useRef, useState } from 'react'
import type { ManagedPhoto, PhotoCategory } from '../lib/managedContent'
import { Icon } from '../components/Icons'
import { AdminImage } from './AdminImage'
import { ConfirmRemoval } from './ConfirmRemoval'
import { categoryNames } from './PhotoEditor'

export type ProjectPhoto = { key: string; photo?: ManagedPhoto; file: File | null }
export type ProjectEdit = { photos: ProjectPhoto[]; removed: ManagedPhoto[]; description: string; category: PhotoCategory; visible: boolean }
export type UploadProgress = { current: number; total: number }

function PhotoPreview({ item, position }: { item: ProjectPhoto; position: number }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!item.file) { setUrl(''); return }
    const preview = URL.createObjectURL(item.file); setUrl(preview)
    return () => URL.revokeObjectURL(preview)
  }, [item.file])
  return <AdminImage src={url || item.photo?.image.small || ''} alt={`Foto ${position + 1} del proyecto`} />
}

export function ProjectEditor({ project, allPhotos, onClose, onSave, onDelete }: { project?: ManagedPhoto; allPhotos: ManagedPhoto[]; onClose: () => void; onDelete: () => void; onSave: (edit: ProjectEdit, progress: (value: UploadProgress) => void) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const replaceInput = useRef<HTMLInputElement>(null)
  const replaceKey = useRef('')
  const [photos, setPhotos] = useState<ProjectPhoto[]>(() => project ? [project, ...(project.detailIds || []).flatMap(id => allPhotos.find(photo => photo.id === id && photo.detailOf === project.id && !photo.deleted) || [])].map(photo => ({ key: photo.id, photo, file: null })) : [])
  const [removed, setRemoved] = useState<ManagedPhoto[]>([])
  const [removeIndex, setRemoveIndex] = useState<number | null>(null)
  const [description, setDescription] = useState(project?.description || '')
  const [category, setCategory] = useState<PhotoCategory>(project?.category || 'pisos')
  const [visible, setVisible] = useState(project?.visible ?? true)
  const [pending, setPending] = useState(false)
  const [progress, setProgress] = useState<UploadProgress | null>(null)
  const [error, setError] = useState('')
  const capacity = Math.min(20, 200 - allPhotos.length + (project ? 1 + (project.detailIds || []).filter(id => allPhotos.some(photo => photo.id === id && !photo.deleted)).length : 0))
  useEffect(() => { dialog.current?.showModal() }, [])
  function validate(files: File[]) {
    if (files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) return 'Elegí fotos JPG, PNG o WebP.'
    if (files.some(file => file.size > 25_000_000)) return 'Cada foto puede pesar hasta 25 MB.'
    return ''
  }
  return <dialog ref={dialog} className="cms-dialog cms-project-dialog" aria-labelledby="project-edit-title" onClose={onClose} onCancel={event => { if (pending) event.preventDefault() }}>
    <form onSubmit={async event => {
      event.preventDefault()
      if (!photos.length) { setError('Agregá al menos una foto del proyecto.'); return }
      setPending(true); setError('')
      try { await onSave({ photos, removed, description: description.trim(), category, visible }, setProgress) }
      catch (failure) { setError(failure instanceof Error ? failure.message : 'No pudimos guardar el proyecto.'); setPending(false); setProgress(null) }
    }}>
      <div className="cms-dialog-head"><div><span className="cms-kicker">GALERÍA DE OBRAS</span><h1 id="project-edit-title">{project ? 'Editar proyecto' : 'Nuevo proyecto'}</h1></div><button type="button" className="cms-icon-button" aria-label="Cerrar editor" disabled={pending} onClick={() => dialog.current?.close()}><Icon name="close" /></button></div>
      <p className="cms-project-intro">Una obra, todas sus fotos. Los clientes podrán recorrerlas al abrir el proyecto.</p>
      <label className="cms-field" htmlFor="project-name">Nombre del proyecto<input id="project-name" value={description} onChange={event => setDescription(event.target.value)} required pattern=".*\S.*" maxLength={180} disabled={pending} autoFocus placeholder="Por ejemplo: Reforma de escalera" /></label>
      <label className="cms-field" htmlFor="project-category">Categoría<select id="project-category" value={category} onChange={event => setCategory(event.target.value as PhotoCategory)} disabled={pending}>{Object.entries(categoryNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <div className="cms-project-photos-heading"><h2>Fotos del proyecto</h2><span>{photos.length} / {capacity}</span></div>
      <p className="cms-help" id="project-photo-help">Podés seleccionar varias a la vez. JPG, PNG o WebP · Hasta 25 MB por foto. La primera se muestra como portada.</p>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden aria-label="Seleccionar fotos del proyecto" onChange={event => {
        const files = Array.from(event.target.files || []); event.target.value = ''
        const message = validate(files)
        if (message) { setError(message); return }
        if (photos.length + files.length > capacity) { setError(`Podés agregar hasta ${capacity - photos.length} fotos más a este proyecto.`); return }
        setPhotos(previous => [...previous, ...files.map(file => ({ key: crypto.randomUUID(), file }))]); setError('')
      }} />
      <input ref={replaceInput} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Reemplazar foto del proyecto" onChange={event => {
        const file = event.target.files?.[0]; event.target.value = ''; if (!file) return
        const message = validate([file]); if (message) { setError(message); return }
        setPhotos(previous => previous.map(item => item.key === replaceKey.current ? { ...item, file } : item)); setError('')
      }} />
      {photos.length > 0 && <ol className="cms-project-photos" role="list">{photos.map((item, index) => <li key={item.key}>
        <div className="cms-project-photo-preview"><PhotoPreview item={item} position={index} /><span>{index === 0 ? 'Portada' : `Foto ${index + 1}`}</span></div>
        <div className="cms-project-photo-actions"><button type="button" disabled={pending} onClick={() => { replaceKey.current = item.key; replaceInput.current?.click() }} aria-label={`Cambiar foto ${index + 1}`}>Cambiar</button><button type="button" disabled={pending} onClick={() => project && photos.length === 1 ? onDelete() : setRemoveIndex(index)} aria-label={`Borrar foto ${index + 1}`}><Icon name="close" size={16} /><span>Borrar</span></button></div>
      </li>)}</ol>}
      <button type="button" className="cms-button cms-button--outline cms-project-add" disabled={pending || photos.length >= capacity} onClick={() => input.current?.click()} aria-describedby="project-photo-help"><span className="cms-plus">+</span>Agregar fotos</button>
      <label className="cms-checkbox"><input type="checkbox" checked={visible} onChange={event => setVisible(event.target.checked)} disabled={pending} />Mostrar proyecto en la galería</label>
      <p className="cms-help">Usá únicamente fotos de obras reales de ConstruYENDO. Los archivos originales no se modifican.</p>
      {progress && <div className="cms-project-progress"><label htmlFor="project-upload-progress">Subiendo foto {progress.current} de {progress.total}…</label><progress id="project-upload-progress" value={progress.current - 1} max={progress.total} /></div>}
      {error && <p role="alert" className="cms-alert cms-alert--error">{error}</p>}
      <div className="cms-dialog-actions"><button type="button" className="cms-button cms-button--ghost" disabled={pending} onClick={() => dialog.current?.close()}>Cancelar</button><button type="submit" className="cms-button cms-button--gold" disabled={pending}>{pending ? 'Preparando proyecto…' : 'Aplicar al borrador'}</button></div>
      {project && <button type="button" className="cms-delete-project" disabled={pending} onClick={onDelete}>Borrar proyecto completo</button>}
    </form>
    {removeIndex !== null && <ConfirmRemoval title="¿Borrar esta foto?" description={removeIndex === 0 && project ? 'La siguiente foto será la portada. Podrás recuperar la anterior desde la papelera después de aplicar el borrador.' : 'Se quitará del proyecto al aplicar el borrador. Las fotos guardadas se podrán recuperar desde la papelera.'} action="Borrar foto" onCancel={() => setRemoveIndex(null)} onConfirm={() => { const item = photos[removeIndex]; if (item.photo) setRemoved(previous => [...previous, item.photo!]); setPhotos(previous => previous.filter((_, index) => index !== removeIndex)); setRemoveIndex(null) }} />}
  </dialog>
}
