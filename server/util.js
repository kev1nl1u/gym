export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function readBody(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new HttpError(413, 'File o testo troppo grande.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export async function readJson(req) {
  const body = await readBody(req, 1024 * 1024)
  try {
    const value = JSON.parse(body.toString('utf8') || '{}')
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch { /* reported below */ }
  throw new HttpError(400, 'Richiesta non valida.')
}

export function text(value, label, max, { required = false } = {}) {
  const s = typeof value === 'string' ? value.trim() : ''
  if (required && !s) throw new HttpError(400, `${label}: campo obbligatorio.`)
  if (s.length > max) throw new HttpError(400, `${label}: massimo ${max} caratteri.`)
  return s
}

/** A moment as a device says it, or null when it makes no sense. */
export function moment(value) {
  const time = Date.parse(value ?? '')
  return time > Date.UTC(2000, 0) && time < Date.now() + 86_400_000 ? new Date(time).toISOString() : null
}

/** A number within [min, max]; empty values become null unless required. */
export function number(value, label, min, max, { required = false, int = false } = {}) {
  if (value === null || value === undefined || value === '') {
    if (required) throw new HttpError(400, `${label}: campo obbligatorio.`)
    return null
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (int && !Number.isInteger(value))) {
    throw new HttpError(400, `${label}: inserisci un numero${int ? ' intero' : ''} tra ${min} e ${max}.`)
  }
  return value
}
