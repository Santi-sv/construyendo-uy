import { useEffect, useRef } from 'react'
import type { Project } from '../lib/gallery'
import { categories, imageDimensions, imageUrl, projectMessage, whatsappUrl } from '../lib/gallery'
import { Brand, Icon } from './Icons'

interface LightboxProps {
  photos: Project[]
  index: number
  onIndexChange: (index: number) => void
  onClose: () => void
}

export function Lightbox({ photos, index, onIndexChange, onClose }: LightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const project = photos[index]
  const album = photos[0]
  const thumbnails = useRef<HTMLDivElement>(null)
  const next = (offset: number) => onIndexChange((index + offset + photos.length) % photos.length)

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
  }, [])

  useEffect(() => {
    const img = new Image()
    img.src = imageUrl(photos[(index + 1) % photos.length].id, 1400)
  }, [index, photos])
  useEffect(() => { thumbnails.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }) }, [index])

  return (
    <dialog ref={dialogRef} className="lightbox project-lightbox" aria-labelledby="lightbox-description" onClose={onClose} onKeyDown={(event) => {
      if (event.key === 'ArrowLeft') { event.preventDefault(); next(-1) }
      if (event.key === 'ArrowRight') { event.preventDefault(); next(1) }
    }}>
      <div className="lightbox-bar">
        <span className="lightbox-brand"><Brand light /><span className="lightbox-bar-label"> / NUESTROS TRABAJOS</span></span>
        <span className="lightbox-counter" aria-live="polite" aria-atomic="true">{index + 1} <span>/ {photos.length}</span></span>
        <button className="icon-button lightbox-close" aria-label="Cerrar visor" onClick={() => dialogRef.current?.close()} autoFocus><Icon name="close" size={25} /></button>
      </div>
      <div className="lightbox-stage" onTouchStart={(event) => { const point = event.changedTouches[0]; touch.current = { x: point.clientX, y: point.clientY } }} onTouchEnd={(event) => {
        if (!touch.current) return
        const point = event.changedTouches[0]
        const deltaX = point.clientX - touch.current.x
        const deltaY = point.clientY - touch.current.y
        if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3) next(deltaX < 0 ? 1 : -1)
        touch.current = null
      }}>
        {photos.length > 1 && <button className="icon-button lightbox-previous" aria-label="Foto anterior" onClick={() => next(-1)}><Icon name="chevron-left" size={28} /></button>}
        <img key={project.id} src={imageUrl(project.id, 1400)} {...imageDimensions(project.id)} alt={project.description} className="lightbox-photo" />
        {photos.length > 1 && <button className="icon-button lightbox-next" aria-label="Foto siguiente" onClick={() => next(1)}><Icon name="chevron-right" size={28} /></button>}
      </div>
      {photos.length > 1 && <div className="project-thumbnails" ref={thumbnails} role="group" aria-label="Fotos de este proyecto">{photos.map((photo, position) => <button key={photo.id} type="button" aria-label={`Ver foto ${position + 1} de ${photos.length}`} aria-pressed={position === index} onClick={() => onIndexChange(position)}><img src={imageUrl(photo.id, 640)} alt="" loading="lazy" /><span>{position + 1}</span></button>)}</div>}
      <div className="lightbox-bottom">
        <div><span className="eyebrow lightbox-category">{categories.find((category) => category.id === album.category)?.label}</span><h1 id="lightbox-description">{album.description}</h1>{photos.length > 1 && <span className="lightbox-hint">Deslizá o elegí una foto del proyecto</span>}</div>
        <a className="button button--whatsapp" href={whatsappUrl(projectMessage(album))} target="_blank" rel="noopener noreferrer"><Icon name="whatsapp" />Quiero algo así<Icon name="arrow" size={18} /></a>
      </div>
    </dialog>
  )
}
