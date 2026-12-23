import test from 'node:test'
import assert from 'node:assert/strict'
import { exifTime } from '../public/js/photo.js'

/** A JPEG with a block before the EXIF one, as cameras write it: main tags, then the ones of the photo. */
function jpeg(little, date, { tag = 0x9003 } = {}) {
  const tiff = Buffer.alloc(80)
  const put16 = (at, v) => (little ? tiff.writeUInt16LE(v, at) : tiff.writeUInt16BE(v, at))
  const put32 = (at, v) => (little ? tiff.writeUInt32LE(v, at) : tiff.writeUInt32BE(v, at))
  tiff.write(little ? 'II' : 'MM', 0, 'latin1')
  put16(2, 42)
  put32(4, 8)
  put16(8, 1) // one tag: where the ones of the photo are
  put16(10, 0x8769)
  put16(12, 4)
  put32(14, 1)
  put32(18, 26)
  put16(26, 1)
  put16(28, tag)
  put16(30, 2)
  put32(32, 20)
  put32(36, 44)
  tiff.write(`${date}\0`, 44, 'latin1')
  const block = (marker, data) => Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data])
  const file = Buffer.concat([Buffer.from([0xff, 0xd8]), block(0xe0, Buffer.from('JFIF\0')), block(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff])), Buffer.from([0xff, 0xda, 0, 2])])
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length)
}

test('when a photo was taken, from the file itself', () => {
  const time = new Date(2024, 8, 28, 16, 54, 4).getTime()
  for (const little of [true, false]) assert.equal(exifTime(jpeg(little, '2024:09:28 16:54:04')).getTime(), time)
  assert.equal(exifTime(jpeg(true, '2024:09:28 16:54:04', { tag: 0x9999 })), null)
  assert.equal(exifTime(jpeg(true, '0000:00:00 00:00:00')), null)
  const whole = jpeg(true, '2024:09:28 16:54:04')
  // Not a JPEG, without EXIF data, or cut at any point: no date, and never an error.
  assert.equal(exifTime(new Uint8Array([1, 2, 3, 4]).buffer), null)
  for (let length = 0; length < 70; length++) assert.equal(exifTime(whole.slice(0, length)), null)
})
