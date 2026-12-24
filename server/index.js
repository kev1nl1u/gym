import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { config } from './config.js'
import { createApp } from './app.js'
import { identify, checkApiRequest } from './auth.js'
import { openDb, openPhotos } from './disk.js'
import { keepBackups } from './backup.js'
import { look } from './python.js'
import { createRests, loadKeys, throughSocket } from './push.js'
import { HttpError, readBody, readJson } from './util.js'

process.umask(0o077)
if (!config.publicOrigin) {
  console.error('Set PALESTRA_ORIGIN, the address of the site, or PALESTRA_LISTEN to try it on this computer: see .env.example.')
  process.exit(1)
}
const db = openDb(config.dataDir)
const photos = openPhotos(config.dataDir)

// --- Static files --------------------------------------------------------------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json',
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
// All it takes to open this version without a network: public/sw.js keeps a copy of it.
files.set('/files.json', {
  data: Buffer.from(JSON.stringify([...files.keys()].flatMap((name) => (/^\/(js|vendor)\/.*\.js$|^\/style\.css$|^\/icons\/.*\.svg$/.test(name) ? `/v/${version}${name}` : name.startsWith('/fonts/') ? name : [])))),
  etag: `"${version}"`, ext: '.json',
})
// Needed to install the app before the login: the proxy has to let them through too.
const isPublic = (p) => p === '/manifest.webmanifest' || p.startsWith('/icons/')

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob:; connect-src 'self'; "
  + "manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

// --- Requests ------------------------------------------------------------------
const app = createApp({
  db,
  files: photos,
  look: (names, words) => look(Object.fromEntries(Object.entries(names).map(([what, name]) => [what, photos.at(name)])), words),
  rests: createRests({ keys: loadKeys(config.dataDir), post: throughSocket(config.pushSocket) }),
  version: () => version,
  logout: config.logout,
})

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (!isPublic(url.pathname)) identify(req)

  if (url.pathname.startsWith('/api/')) {
    checkApiRequest(req)
    res.setHeader('Cache-Control', 'no-store')
    const photo = req.method === 'GET' && /^\/api\/photos\/(\d{1,15})$/.exec(url.pathname)
    if (photo) return sendPhoto(req, res, app.picture(Number(photo[1]), url.searchParams))
    return sendJson(res, 200, await app.call(req.method, url, { json: () => readJson(req), bytes: () => readBody(req, config.maxPhotoBytes) }))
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

async function sendPhoto(req, res, { name, type }) {
  res.setHeader('ETag', `"${name}"`)
  res.setHeader('Cache-Control', 'private, no-cache')
  if (req.headers['if-none-match'] === `"${name}"`) return res.writeHead(304).end()
  const data = await fs.promises.readFile(photos.at(name))
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length })
  res.end(data)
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
app.start()

if (config.listen) {
  const [host, port] = config.listen.split(':')
  server.listen(Number(port), host, () => console.log(`palestra on http://${config.listen}`))
} else if (process.env.LISTEN_FDS === '1') {
  server.listen({ fd: 3 }, () => console.log('palestra on the systemd socket'))
} else {
  console.error('Set PALESTRA_LISTEN, or start it through a systemd socket.')
  process.exit(1)
}
function stop() {
  // Closing the database moves the last changes from its journal into the main file.
  server.close(() => { db.close(); process.exit(0) })
  server.closeIdleConnections()
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, stop)
