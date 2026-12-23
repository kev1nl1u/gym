import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { config } from './config.js'
import { identify, checkApiRequest } from './auth.js'
import { openDb } from './db.js'
import { keepBackups } from './backup.js'
import { createStore } from './store.js'
import { createReader } from './ocr.js'
import { createRests, loadKeys, throughSocket } from './push.js'
import { HttpError, readBody, readJson, text } from './util.js'

process.umask(0o077)
const db = openDb(config.dataDir)
const store = createStore(db)
const photoDir = path.join(config.dataDir, 'photos')
fs.mkdirSync(photoDir, { recursive: true })

const photoPath = (file) => path.join(photoDir, file)
const removePhotos = (files) => files.forEach((f) => fs.rmSync(photoPath(f), { force: true }))
// Files made from a photo: the sheet alone, and its rows.
const SHEET = 'foglio-'
const STRIPS = 'righe-'

const reader = createReader({
  files: (id) => ({ photo: photoPath(store.photo(id).file), sheet: photoPath(`${SHEET}${randomUUID()}.jpg`), strips: photoPath(`${STRIPS}${randomUUID()}.jpg`) }),
  own: () => store.vocabulary(),
  // The photo stays as it was uploaded: a cut that went wrong can be made again.
  done: (id, page, { sheet, strips }) => removePhotos(store.setPage(id, page, { cut: page.cut ? path.basename(sheet) : null, strips: path.basename(strips) })),
  failed: (id) => removePhotos(store.setPage(id, { failed: true, lines: [] })),
  idle: () => store.arrangeDrafts(),
})

const rests = createRests({ keys: loadKeys(config.dataDir), post: throughSocket(config.pushSocket) })

function imageType(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['jpg', 'image/jpeg']
  if (b.subarray(0, 8).toString('latin1') === '\x89PNG\r\n\x1a\n') return ['png', 'image/png']
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return ['webp', 'image/webp']
  throw new HttpError(415, 'Formato non supportato. Usa JPEG, PNG o WebP.')
}

// Nothing stays on disk without a place in the app: what no plan shows becomes a draft.
for (const file of store.strayFiles(fs.readdirSync(photoDir))) {
  // Left by a reading that was interrupted: it can be made again from its photo.
  if (file.startsWith(SHEET) || file.startsWith(STRIPS)) { removePhotos([file]); continue }
  try {
    store.addPhoto(file, imageType(fs.readFileSync(photoPath(file)))[1], { createdAt: fs.statSync(photoPath(file)).mtime.toISOString() })
  } catch {
    console.error('not a photo:', file)
  }
}
store.adoptPhotos()

/** When a photo was taken, if the app says something sensible. */
function takenAt(value) {
  const time = Date.parse(value ?? '')
  return time > Date.UTC(2000, 0) && time < Date.now() + 86_400_000 ? new Date(time).toISOString() : null
}

// Handlers get { req, res, q, id } and return JSON; `id` is the number in the path.
const routes = [
  ['GET', '/api/state', () => ({ ...store.state(), left: reader.left(), version })],
  ['POST', '/api/exercises', async ({ req }) => store.createExercise(await readJson(req))],
  ['POST', '/api/tips', async ({ req }) => ({ items: store.tips(await readJson(req)) })],
  ['PUT', '/api/exercises/:id', async ({ req, id }) => store.updateExercise(id, await readJson(req))],
  ['POST', '/api/exercises/:id/move', async ({ req, id }) => store.moveLabel(id, await readJson(req))],
  ['DELETE', '/api/exercises/:id', ({ id }) => { store.deleteExercise(id) }],
  ['GET', '/api/exercises/:id/history', ({ id }) => store.exerciseHistory(id)],
  ['GET', '/api/strengths', () => store.strengths()],
  ['GET', '/api/exercises/:id/suggestion', ({ id, q }) => store.suggestFor(id, Number(q.get('workout')) || 0, text(q.get('label'), 'Nome', 80))],

  ['GET', '/api/days/:id', ({ id }) => store.day(id)],
  ['PUT', '/api/days/:id', async ({ req, id }) => { store.markDay(id, await readJson(req)) }],
  ['GET', '/api/plans', () => store.sheets()],
  ['GET', '/api/plans/:id', ({ id }) => store.plan(id, true)],
  ['POST', '/api/plans', async ({ req }) => store.savePlan(await readJson(req))],
  ['PUT', '/api/plans/:id', async ({ req, id }) => store.savePlan(await readJson(req), id)],
  ['POST', '/api/plans/:id/activate', ({ id }) => store.activate(id)],
  ['POST', '/api/plans/:id/archive', ({ id }) => store.archive(id)],
  ['DELETE', '/api/plans/:id', ({ id }) => removePhotos(store.deletePlan(id))],

  ['POST', '/api/drafts', async ({ req }) => store.newDraft(store.typed(text((await readJson(req)).text, 'Testo', 20_000, { required: true })))],
  ['GET', '/api/drafts/:id', ({ id }) => ({ ...store.draft(id), left: reader.left() })],
  ['POST', '/api/drafts/:id/open', ({ id }) => store.openDraft(id)],
  ['PUT', '/api/drafts/:id', async ({ req, id }) => { store.saveDraft(id, (await readJson(req)).data) }],
  ['DELETE', '/api/drafts/:id', ({ id }) => {
    const photos = store.deleteDraft(id)
    photos.forEach((p) => reader.stop(p.id))
    removePhotos(photos.flatMap((p) => p.files))
  }],

  ['POST', '/api/photos', async ({ req, q }) => {
    const draftId = q.has('draft') ? store.draft(Number(q.get('draft')) || 0).id : null
    const data = await readBody(req, config.maxPhotoBytes)
    const [ext, mime] = imageType(data)
    const file = `${randomUUID()}.${ext}`
    await fs.promises.writeFile(photoPath(file), data)
    try {
      const photo = store.addPhoto(file, mime, { draftId, takenAt: takenAt(q.get('taken')) })
      reader.add(photo.id)
      return photo
    } catch (err) {
      removePhotos([file])
      throw err
    }
  }],
  // The sheet alone, with ?intera the photo as it was uploaded, with ?righe its rows.
  ['GET', '/api/photos/:id', async ({ req, res, q, id }) => {
    const { file, cut, strips, mime } = store.photo(id)
    if (q.has('righe') && !strips) throw new HttpError(404, 'Foto non ancora letta.')
    const name = q.has('righe') ? strips : q.has('intera') ? file : cut ?? file
    res.setHeader('ETag', `"${name}"`)
    res.setHeader('Cache-Control', 'private, no-cache')
    if (req.headers['if-none-match'] === `"${name}"`) return res.writeHead(304).end()
    const data = await fs.promises.readFile(photoPath(name))
    res.writeHead(200, { 'Content-Type': name === file ? mime : 'image/jpeg', 'Content-Length': data.length })
    res.end(data)
  }],
  // Again, after a reading that failed.
  ['POST', '/api/photos/:id/read', ({ id }) => {
    if (!store.photo(id).draft_id) throw new HttpError(409, 'Foto già salvata con una scheda.')
    removePhotos(store.setPage(id, null))
    reader.add(id)
  }],
  ['POST', '/api/photos/:id/move', async ({ req, id }) => store.movePhoto(id, (await readJson(req)).draft || null)],
  ['POST', '/api/parse', async ({ req }) => store.parse(text((await readJson(req)).text, 'Testo', 20_000))],

  ['GET', '/api/workouts', () => store.history()],
  ['POST', '/api/workouts', async ({ req }) => store.startWorkout((await readJson(req)).dayId)],
  ['GET', '/api/workouts/:id', ({ id }) => store.workout(id)],
  ['POST', '/api/workouts/:id/days', async ({ req, id }) => store.addDay(id, await readJson(req))],
  ['DELETE', '/api/workouts/:id', ({ id }) => { store.deleteWorkout(id) }],
  ['POST', '/api/workouts/:id/finish', ({ id }) => store.finishWorkout(id)],
  ['POST', '/api/workouts/:id/sets', async ({ req, id }) => store.addSet(id, await readJson(req))],
  ['PUT', '/api/sets/:id', async ({ req, id }) => store.updateSet(id, await readJson(req))],
  ['DELETE', '/api/sets/:id', ({ id }) => { store.deleteSet(id) }],

  // The end of a rest, for a phone that will be asleep: see push.js.
  ['GET', '/api/rest', () => ({ key: rests.key })],
  ['PUT', '/api/rest', async ({ req }) => { rests.set(await readJson(req)) }],

  ['PUT', '/api/settings', async ({ req }) => store.saveSettings(await readJson(req))],
  ['POST', '/api/body', async ({ req }) => store.saveBody(await readJson(req))],
  ['DELETE', '/api/body', ({ q }) => store.deleteBody(q.get('date') || '')],
].map(([method, route, handler]) => [method, new RegExp(`^${route.replace(':id', '(\\d{1,15})')}$`), handler])

// --- Static files --------------------------------------------------------------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
}
// Read once at the start, so the pages always match the server they talk to.
const files = new Map()
for (const entry of fs.readdirSync(config.publicDir, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const full = path.join(entry.parentPath, entry.name)
  const data = fs.readFileSync(full)
  const etag = `"${createHash('sha256').update(data).digest('base64url').slice(0, 22)}"`
  files.set(`/${path.relative(config.publicDir, full)}`, { data, etag, ext: path.extname(full) })
}
/**
 * Of all the files together. Pages ask for them under /v/<version>/, a new address at every update: what is in
 * front of this server tells browsers to keep scripts for hours, whatever is said here. An open page compares
 * it with the one of the state to know that it is out of date.
 */
const version = createHash('sha256').update([...files].map(([name, f]) => name + f.etag).join()).digest('base64url').slice(0, 12)
const index = files.get('/index.html')
files.set('/', { ...index, data: Buffer.from(index.data.toString().replaceAll('{version}', version)), etag: `"${version}"` })
files.delete('/index.html')
// Needed to install the app before the login: the proxy has to let them through too.
const isPublic = (p) => p === '/manifest.webmanifest' || p.startsWith('/icons/')

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob:; connect-src 'self'; "
  + "manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (!isPublic(url.pathname)) identify(req)

  if (url.pathname.startsWith('/api/')) {
    checkApiRequest(req)
    res.setHeader('Cache-Control', 'no-store')
    for (const [method, re, handler] of routes) {
      const m = method === req.method && re.exec(url.pathname)
      if (!m) continue
      const out = await handler({ req, res, q: url.searchParams, id: Number(m[1]) })
      if (!res.writableEnded) sendJson(res, 200, out ?? { ok: true })
      return
    }
    throw new HttpError(404, 'App aggiornata. Ricarica la pagina.')
  }

  const [, asked, name] = /^\/v\/([\w-]+)(\/.+)$/.exec(url.pathname) ?? [null, null, url.pathname]
  const file = files.get(name)
  if (!file || !['GET', 'HEAD'].includes(req.method)) throw new HttpError(404, 'Pagina non trovata.')
  const { data, etag, ext } = file
  if (ext === '.html') res.setHeader('Content-Security-Policy', CSP)
  res.setHeader('ETag', etag)
  // A page of the version before gets the files of now, but does not keep them under the old address.
  res.setHeader('Cache-Control', asked === version ? 'private, max-age=31536000, immutable' : asked ? 'no-store' : ext === '.woff2' ? 'public, max-age=31536000' : 'private, no-cache')
  if (req.headers['if-none-match'] === etag) return res.writeHead(304).end()
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Content-Length': data.length })
  res.end(req.method === 'HEAD' ? undefined : data)
}

function sendJson(res, status, value) {
  const data = Buffer.from(JSON.stringify(value))
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': data.length })
  res.end(data)
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    const known = err instanceof HttpError
    if (!known) console.error(req.method, req.url, err)
    if (res.headersSent) return res.destroy()
    // The rest of a refused upload is not read: close instead of reusing the connection.
    if (!req.complete) res.setHeader('Connection', 'close')
    sendJson(res, known ? err.status : 500, { error: known ? err.message : 'Errore del server. Riprova.' })
  })
})

keepBackups(db, config.dataDir)
for (const id of store.unreadPhotos()) reader.add(id)
reader.start()

if (config.listen) {
  const [host, port] = config.listen.split(':')
  server.listen(Number(port), host, () => console.log(`palestra on http://${config.listen}`))
} else if (process.env.LISTEN_FDS === '1') {
  server.listen({ fd: 3 }, () => console.log('palestra on the systemd socket'))
} else {
  console.error('Start it through a systemd socket, or set PALESTRA_LISTEN=127.0.0.1:PORT for local tests.')
  process.exit(1)
}
function stop() {
  // Closing the database moves the last changes from its journal into the main file.
  server.close(() => { db.close(); process.exit(0) })
  server.closeIdleConnections()
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, stop)
