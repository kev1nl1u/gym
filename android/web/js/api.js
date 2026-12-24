import { createApp } from '../../server/app.js'
import { setUp } from '../../server/db.js'
import { HttpError } from '../../server/util.js'
import { PhoneDatabase } from './database.js'
import { android, answer, on } from './native.js'
import { shrink, takenAt } from './photo.js'

// In place of public/js/api.js: here the app has no server, what the site asks to it is done in the page (server/app.js) with the
// database, the photos and the reader of the phone.

const base64 = (data) => new Promise((done, fail) => {
  const reader = Object.assign(new FileReader(), { onload: () => done(reader.result.slice(reader.result.indexOf(',') + 1)), onerror: () => fail(reader.error) })
  reader.readAsDataURL(new Blob([data]))
})

const files = {
  names: () => answer(android.photos()).names,
  head: (name) => Uint8Array.from(atob(answer(android.photo(name)).head), (c) => c.charCodeAt(0)),
  date: (name) => answer(android.photo(name)).date,
  save: async (name, data) => { answer(android.savePhoto(name, await base64(data))) },
  remove: (names) => { if (names.length) answer(android.removePhotos(JSON.stringify(names))) },
}

let last = 0
/** Reads a photo with ocr/native, in a process of its own: see Reading.java. */
function look({ photo, sheet, strips }, { names, sets }) {
  const job = ++last
  const words = [...names.map((w) => `N\t${w.shape}\t${w.cost}`), ...sets.map((w) => `S\t${w.shape}\t${w.cost}`)].join('\n')
  const from = Date.now()
  const result = new Promise((done, fail) => {
    const stop = on('reading', (end) => {
      if (end.job !== job) return
      stop()
      if (!end.text) return fail(new Error(end.error))
      localStorage.setItem(SECONDS, Math.ceil((Date.now() - from) / 1000))
      done(end.text)
    })
  })
  answer(android.read(job, photo, sheet, strips, words))
  return { answer: result, stop: () => android.stopReading(job) }
}

const SECONDS = 'reading-seconds'
/** Seconds for a photo: the ones of the last. */
export const reading = { seconds: () => Number(localStorage.getItem(SECONDS)) || 10, hint: 'Non uscire dall’app, fronte e retro vengono abbinati automaticamente.' }

// The pages on the screen, "/v/3/public/js/api.js", and the ones there are now: another version can arrive meanwhile.
export const version = new URL(import.meta.url).pathname.split('/')[2]
export const newest = () => android.version()

// No network in between, and nobody else who changes the data: what public/js/api.js does about them is not needed.
export const connection = { now: () => null, watch: () => () => {} }
export const onReturn = () => () => {}
export const kept = async () => null
export const atHand = () => {}

const OPENING = 'Dati non leggibili. Riavvia l’app o ripristina una copia dal profilo.'
let app = null
function open() {
  const db = setUp(new PhoneDatabase())
  const made = createApp({
    db, files, look,
    rests: { key: null, set: ({ ms, text }) => { answer(android.rest(ms ?? -1, text ?? '')) } },
    version: () => version,
  })
  // The photos are not in the copy that Google keeps: what showed them is put right.
  if (android.withoutPhotos()) made.forgetPhotos()
  made.start()
  return made
}

/** Photos taken while Android had closed the page to make room for the camera (MainActivity.java): sheets to complete, like the ones just sent. */
async function takeLost() {
  const { names } = answer(android.lostPhotos())
  for (const name of names) {
    try {
      const photo = await (await fetch(`/lost/${name}`)).blob()
      const small = await shrink(photo)
      await app.call('POST', new URL(`/api/photos?taken=${await takenAt(photo)}`, location.origin), { bytes: async () => new Uint8Array(await small.arrayBuffer()) })
    } catch (err) { console.error('lost photo:', err) }
    android.dropPhoto(name)
  }
  if (names.length) location.replace('#/schede')
}
let lost = null

let first
/** Once the page has had its first answer. */
export const opened = new Promise((done) => { first = done })

/** The same requests as on the site. Throws an Error whose message can be shown as it is. */
export async function api(method, path, body) {
  try {
    app ??= open()
  } catch (err) {
    console.error('opening the data:', err)
    throw new Error(OPENING)
  }
  await (lost ??= takeLost().catch((err) => console.error('lost photos:', err)))
  // As if it went through a connection: what comes out is a copy, that the page can change.
  const copy = (value) => JSON.parse(JSON.stringify(value ?? {}))
  try {
    const out = copy(await app.call(method, new URL(`/api/${path}`, location.origin), { json: async () => copy(body), bytes: async () => new Uint8Array(await body.arrayBuffer()) }))
    first()
    return out
  } catch (err) {
    if (err instanceof HttpError) throw Object.assign(new Error(err.message), { status: err.status })
    console.error(method, path, err)
    throw new Error('Operazione non riuscita. Riprova.')
  }
}
