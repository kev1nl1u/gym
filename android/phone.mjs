// A phone made of this computer, to try the pages of the app in a browser: the same methods as Bridge.java, over a folder.
//   node android/phone.mjs PORT FOLDER [READER NETWORKS]     READER: ocr/native built for this computer; without it no photo is read
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pages } from './pages.mjs'

const [port, folder, reader, networks] = process.argv.slice(2)
const photos = path.join(folder, 'photos')
const lost = path.join(folder, 'lost') // what a camera left when the page was gone
for (const dir of [photos, lost]) fs.mkdirSync(dir, { recursive: true })
const db = new DatabaseSync(path.join(folder, 'palestra.db'))
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.jpg': 'image/jpeg', '.webp': 'image/webp' }

const listeners = new Set()
const tell = (event, data = {}) => listeners.forEach((res) => res.write(`data: ${JSON.stringify([event, data])}\n\n`))
const state = { app: '1.0', folder: null, copied: null, failed: null, google: false, update: null, size: null }
const change = (part) => { Object.assign(state, part); tell('status', state) }
const later = (event, data, ms = 300) => { setTimeout(() => tell(event, data), ms) }
const jobs = new Map()
let allowed = process.env.NOTIFICATIONS ?? 'ask'
let web = 1

const android = {
  query(sql, values) {
    try {
      const st = db.prepare(sql)
      if (!/^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql)) { const { changes, lastInsertRowid } = st.run(...JSON.parse(values)); return { changes, id: Number(lastInsertRowid) } }
      const rows = st.all(...JSON.parse(values))
      const names = Object.keys(rows[0] ?? {})
      return { names, rows: rows.map((r) => names.map((n) => r[n])) }
    } catch (err) { return { error: err.message } }
  },
  photos: () => ({ names: fs.readdirSync(photos) }),
  photo: (name) => ({ head: fs.readFileSync(path.join(photos, name)).subarray(0, 12).toString('base64'), date: fs.statSync(path.join(photos, name)).mtime.toISOString() }),
  savePhoto: (name, data) => { fs.writeFileSync(path.join(photos, name), Buffer.from(data, 'base64')); return {} },
  removePhotos: (names) => { JSON.parse(names).forEach((n) => fs.rmSync(path.join(photos, n), { force: true })); return {} },
  lostPhotos: () => ({ names: fs.readdirSync(lost) }),
  dropPhoto: (name) => { fs.rmSync(path.join(lost, name)); return {} },
  read(job, photo, sheet, strips, words) {
    if (!reader) { later('reading', { job, error: 'no reader' }); return {} }
    const at = (n) => path.join(photos, n)
    const child = execFile(reader, [...['detector.onnx', 'body.onnx', 'hand.bin'].map((n) => path.join(networks, n)), at(photo), at(sheet), at(strips)], { maxBuffer: 8e6 }, (err, text) => { jobs.delete(job); tell('reading', err ? { job, error: err.message } : { job, text }) })
    child.stdin.end(words)
    jobs.set(job, child)
    return {}
  },
  stopReading: (job) => { jobs.get(job)?.kill() },
  rest: (ms, text) => { console.log('rest', ms, text); return {} },
  clearRest() {},
  notifications: () => allowed,
  askNotifications: () => { allowed = 'yes'; later('notifications', {}) },
  awake: (on) => { console.log('awake', on) },
  version: () => String(web),
  withoutPhotos: () => false,
  ready: () => { console.log('ready', web) },
  status: () => state,
  chooseFolder: () => { change({ folder: 'Documenti/Palestra' }); later('chooseFolder', {}) },
  forgetFolder: () => change({ folder: null, copied: null, failed: null }),
  copyNow: () => change({ failed: null, copied: Date.now() }),
  setGoogle: (on) => change({ google: on }),
  exportCopy: () => later('exportCopy', {}),
  chooseCopy: () => later('chooseCopy', { at: Date.now() - 86_400_000, plans: 14, workouts: 3, photos: 25 }),
  restore: () => later('restore', { error: 'Copia non leggibile.' }),
  checkUpdates: () => { change({ update: 'checking' }); setTimeout(() => { const next = process.env.UPDATE ?? 'latest'; if (next === 'page') web++; change({ update: next, size: next === 'app' ? 43_016_632 : null }) }, 900) },
  getUpdate: () => console.log('update'),
}
const RAW = new Set(['version', 'withoutPhotos', 'notifications']) // what is not JSON

const FAKE = `window.android = new Proxy({}, { get: (_, name) => (...given) => {
  const r = new XMLHttpRequest(); r.open('POST', '/android/' + name, false); r.send(JSON.stringify(given)); return r.responseText === '' ? undefined : JSON.parse(r.responseText) } })
new EventSource('/events').onmessage = (e) => window.fromAndroid?.(...JSON.parse(e.data))`

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://phone')
  const send = (data, type) => { res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(data) }
  if (url.pathname === '/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(':\n\n'); listeners.add(res); req.on('close', () => listeners.delete(res)); return }
  if (url.pathname.startsWith('/android/')) {
    const name = url.pathname.slice(9)
    const out = android[name](...JSON.parse(Buffer.concat(await Array.fromAsync(req)).toString()))
    return send(out === undefined ? '' : JSON.stringify(RAW.has(name) ? out : JSON.stringify(out)), 'text/plain')
  }
  if (url.pathname.startsWith('/lost/')) return send(fs.readFileSync(path.join(lost, path.basename(url.pathname))), 'image/jpeg')
  if (url.pathname === '/notices.txt') return send('Licences', 'text/plain')
  if (url.pathname === '/fake.js') return send(FAKE, 'text/javascript')
  const photo = /^\/api\/photos\/(\d+)$/.exec(url.pathname)
  if (photo) {
    const row = db.prepare('SELECT file, cut, strips FROM photos WHERE id = ?').get(Number(photo[1]))
    const name = row && (url.searchParams.has('righe') ? row.strips : url.searchParams.has('intera') ? row.file : row.cut ?? row.file)
    if (name && fs.existsSync(path.join(photos, name))) return send(fs.readFileSync(path.join(photos, name)), TYPES[path.extname(name)])
  }
  // Made again every time: a change is seen by loading the page again.
  const { files, texts } = pages(web)
  const name = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/v\/\d+\//, '').replace(/^\/(?=icons|fonts)/, 'public/').replace(/^\//, '')
  if (texts[name]) return send(texts[name].replace('<head>', '<head>\n  <script src="/fake.js"></script>'), 'text/html; charset=utf-8')
  if (files[name]) return send(fs.readFileSync(files[name]), `${TYPES[path.extname(name)]}; charset=utf-8`)
  res.writeHead(404).end()
}).listen(Number(port), '127.0.0.1', () => console.log(`phone on http://127.0.0.1:${port}`))
