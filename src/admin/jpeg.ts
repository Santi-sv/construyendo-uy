// Se usa sobre el JPEG ya exportado por canvas, con la orientación aplicada a los píxeles.
// Safari puede añadir EXIF al exportar; se conservan el perfil de color y los datos de imagen.
export function stripJpegMetadata(data: Uint8Array): ArrayBuffer {
  const invalid = () => new Error('No pudimos preparar una imagen JPEG válida. Probá con otra foto.')
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8 || data.at(-2) !== 0xff || data.at(-1) !== 0xd9) throw invalid()
  const parts: Uint8Array[] = [data.subarray(0, 2)]
  let offset = 2
  while (offset < data.length - 2) {
    const start = offset
    if (data[offset++] !== 0xff) throw invalid()
    while (data[offset] === 0xff) offset++
    const marker = data[offset++]
    if (marker === undefined || marker === 0 || marker === 0xd8 || marker === 0xd9 || offset + 2 > data.length) throw invalid()
    const length = data[offset] * 256 + data[offset + 1]
    const end = offset + length
    if (length < 2 || end > data.length - 2) throw invalid()
    if (marker === 0xda) {
      // Desde SOS, copiar intactos los datos comprimidos, incluidos los bytes FF escapados.
      parts.push(data.subarray(start))
      const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
      let position = 0
      for (const part of parts) { output.set(part, position); position += part.length }
      return output.buffer
    }
    // APP1: EXIF/XMP, APP13: IPTC/Photoshop, COM: comentarios. APP2 (ICC) se conserva.
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) parts.push(data.subarray(start, end))
    offset = end
  }
  throw invalid()
}
