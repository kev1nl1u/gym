// What happens to a photo before it is uploaded.

/** Time a JPEG was taken according to its EXIF data, or null. */
export function exifTime(buffer) {
  const view = new DataView(buffer)
  const text = (at, length) => String.fromCharCode(...new Uint8Array(buffer, at, Math.min(length, view.byteLength - at)))
  try {
    if (view.getUint16(0) !== 0xffd8) return null
    // The blocks at the start of the file, up to the one with the EXIF data.
    let at = 2
    while (view.getUint16(at) !== 0xffe1 || text(at + 4, 4) !== 'Exif') {
      if (view.getUint8(at) !== 0xff || view.getUint16(at) === 0xffda) return null
      at += 2 + view.getUint16(at + 2)
    }
    const start = at + 10
    const little = view.getUint16(start) === 0x4949
    const tags = (from) => {
      const found = new Map()
      for (let n = 0; n < view.getUint16(start + from, little); n++) {
        const tag = start + from + 2 + 12 * n
        found.set(view.getUint16(tag, little), view.getUint32(tag + 8, little))
      }
      return found
    }
    const main = tags(view.getUint32(start + 4, little))
    const photo = main.has(0x8769) ? tags(main.get(0x8769)) : new Map()
    const place = photo.get(0x9003) ?? photo.get(0x9004) ?? main.get(0x0132)
    if (place === undefined) return null
    // "2024:09:28 16:54:04", in the time of the phone.
    const [year, month, day, hour, minute, second] = text(start + place, 19).split(/[: ]/).map(Number)
    const time = new Date(year, month - 1, day, hour, minute, second)
    return year > 1999 && !Number.isNaN(time.getTime()) ? time : null
  } catch {
    return null // damaged, or cut short
  }
}

/** When a photo was taken: what is written in it, otherwise the date of the file. */
export async function takenAt(file) {
  let start
  // A photo that is only on the cloud, or was deleted since it was chosen.
  try { start = await file.slice(0, 256 * 1024).arrayBuffer() } catch { throw new Error('File non leggibile. Sceglilo di nuovo.') }
  const time = exifTime(start)
  return (time ?? new Date(file.lastModified || Date.now())).toISOString()
}

/** Smaller upright JPEG: phone photos are far bigger than the reader needs. */
export async function shrink(file) {
  let bitmap
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { return file }
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) })
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return (await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.92))) ?? file
}
