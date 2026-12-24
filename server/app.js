import { createReader } from './ocr.js'
import { createStore } from './store.js'
import { HttpError, moment, text } from './util.js'

// What the app does, whoever asks: the web server (index.js) or, on the phone, the page itself (android/web/js/api.js).

// Files made from a photo: the sheet alone, and its rows.
const SHEET = 'foglio-'
const STRIPS = 'righe-'

/** [extension, type] of a picture, from its first bytes. */
function imageType(data) {
  const start = String.fromCharCode(...data.subarray(0, 12))
  if (start.startsWith('\xff\xd8\xff')) return ['jpg', 'image/jpeg']
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return ['png', 'image/png']
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return ['webp', 'image/webp']
  throw new HttpError(415, 'Formato non supportato. Usa JPEG, PNG o WebP.')
}

/**
 * db: see db.js. files: the folder of the photos, { names(), head(name), date(name), save(name, data), remove(names) }.
 * look: how a photo is read, see ocr.js. rests: { key, set() }, see push.js. version(): of the app, for the pages already open.
 * logout: the address that ends the login, where there is one.
 */
export function createApp({ db, files, look, rests, version, logout }) {
  const store = createStore(db)
  const reader = createReader({
    look,
    files: (id) => ({ photo: store.photo(id).file, sheet: `${SHEET}${crypto.randomUUID()}.jpg`, strips: `${STRIPS}${crypto.randomUUID()}.jpg` }),
    own: () => store.vocabulary(),
    // The photo stays as it was uploaded: a cut that went wrong can be made again.
    done: (id, page, { sheet, strips }) => files.remove(store.setPage(id, page, { cut: page.cut ? sheet : null, strips })),
    failed: (id) => files.remove(store.setPage(id, { failed: true, lines: [] })),
    idle: () => store.arrangeDrafts(),
  })

  // Handlers get { q, id, uid, json(), bytes() }: `id` is the number in the path, `uid` the code, the others what comes with the request.
  const routes = [
    ['GET', '/api/state', () => ({ ...store.state(), left: reader.left(), version: version(), logout })],
    ['POST', '/api/exercises', async ({ json }) => store.createExercise(await json())],
    ['POST', '/api/tips', async ({ json }) => ({ items: store.tips(await json()) })],
    ['PUT', '/api/exercises/:id', async ({ json, id }) => store.updateExercise(id, await json())],
    ['POST', '/api/exercises/:id/move', async ({ json, id }) => store.moveLabel(id, await json())],
    ['DELETE', '/api/exercises/:id', ({ id }) => { store.deleteExercise(id) }],
    ['GET', '/api/exercises/:id/history', ({ id }) => store.exerciseHistory(id)],
    ['GET', '/api/strengths', () => store.strengths()],
    ['GET', '/api/exercises/:id/suggestion', ({ id, q }) => {
      const count = (name) => (q.has(name) ? Number(q.get(name)) : null)
      return store.suggestFor(id, { workout: q.get('workout'), label: text(q.get('label'), 'Nome', 80), sets: count('sets'), reps: count('reps'), timed: q.has('timed') })
    }],

    ['PUT', '/api/days/:id', async ({ json, id }) => { store.markDay(id, await json()) }],
    ['GET', '/api/plans', () => store.sheets()],
    ['GET', '/api/plans/:id', ({ id }) => store.plan(id, true)],
    ['POST', '/api/plans', async ({ json }) => store.savePlan(await json())],
    ['PUT', '/api/plans/:id', async ({ json, id }) => store.savePlan(await json(), id)],
    ['POST', '/api/plans/:id/activate', ({ id }) => store.activate(id)],
    ['POST', '/api/plans/:id/archive', ({ id }) => store.archive(id)],
    ['DELETE', '/api/plans/:id', ({ id }) => files.remove(store.deletePlan(id))],

    ['POST', '/api/pauses', async ({ json }) => { store.savePause(await json()) }],
    ['PUT', '/api/pauses/:id', async ({ json, id }) => { store.savePause(await json(), id) }],
    ['DELETE', '/api/pauses/:id', ({ id }) => { store.deletePause(id) }],

    ['POST', '/api/drafts', async ({ json }) => store.newDraft(store.typed(text((await json()).text, 'Testo', 20_000, { required: true })))],
    ['GET', '/api/drafts/:id', ({ id }) => ({ ...store.draft(id), left: reader.left() })],
    ['POST', '/api/drafts/:id/open', ({ id }) => store.openDraft(id)],
    ['PUT', '/api/drafts/:id', async ({ json, id }) => { store.saveDraft(id, (await json()).data) }],
    ['DELETE', '/api/drafts/:id', ({ id }) => {
      const photos = store.deleteDraft(id)
      photos.forEach((p) => reader.stop(p.id))
      files.remove(photos.flatMap((p) => p.files))
    }],

    ['POST', '/api/photos', async ({ bytes, q }) => {
      const draftId = q.has('draft') ? store.draft(Number(q.get('draft')) || 0).id : null
      const data = await bytes()
      const [ext, mime] = imageType(data)
      const file = `${crypto.randomUUID()}.${ext}`
      await files.save(file, data)
      try {
        const photo = store.addPhoto(file, mime, { draftId, takenAt: moment(q.get('taken')) })
        reader.add(photo.id)
        return photo
      } catch (err) {
        files.remove([file])
        throw err
      }
    }],
    // Again, after a reading that failed.
    ['POST', '/api/photos/:id/read', ({ id }) => {
      if (!store.photo(id).draft_id) throw new HttpError(409, 'Foto già salvata con una scheda.')
      files.remove(store.setPage(id, null))
      reader.add(id)
    }],
    ['POST', '/api/photos/:id/move', async ({ json, id }) => store.movePhoto(id, (await json()).draft || null)],
    ['POST', '/api/parse', async ({ json }) => store.parse(text((await json()).text, 'Testo', 20_000))],

    ['GET', '/api/workouts', () => store.history()],
    ['POST', '/api/workouts', async ({ json }) => store.saveWorkout(await json())],
    ['GET', '/api/workouts/:uid', ({ uid }) => store.workout(uid)],
    ['DELETE', '/api/workouts/:uid', ({ uid }) => { store.deleteWorkout(uid) }],

    // The end of a rest, for a phone that will be asleep: see push.js.
    ['GET', '/api/rest', () => ({ key: rests.key })],
    ['PUT', '/api/rest', async ({ json }) => { rests.set(await json()) }],

    ['PUT', '/api/settings', async ({ json }) => store.saveSettings(await json())],
    ['POST', '/api/body', async ({ json }) => store.saveBody(await json())],
    ['DELETE', '/api/body', ({ q }) => store.deleteBody(q.get('date') || '')],
  ].map(([method, route, handler]) => [method, new RegExp(`^${route.replace(':id', '(\\d{1,15})').replace(':uid', '([\\w-]{1,64})')}$`), handler])

  return {
    /** The answer to a request, ready to become JSON. url: a URL; from: { json(), bytes() }, what comes with it. */
    async call(method, url, from) {
      for (const [verb, re, handler] of routes) {
        const m = verb === method && re.exec(url.pathname)
        if (m) return await handler({ ...from, q: url.searchParams, id: Number(m[1]), uid: m[1] }) ?? { ok: true }
      }
      throw new HttpError(404, 'App aggiornata. Ricarica la pagina.')
    },
    /** { name, type } of the picture behind /api/photos/:id. The sheet alone, with ?intera the photo as it was uploaded, with ?righe its rows. */
    picture(id, q) {
      const { file, cut, strips, mime } = store.photo(id)
      if (q.has('righe') && !strips) throw new HttpError(404, 'Foto non ancora letta.')
      const name = q.has('righe') ? strips : q.has('intera') ? file : cut ?? file
      return { name, type: name === file ? mime : 'image/jpeg' }
    },
    /** After a copy that has the data but not the photos. */
    forgetPhotos: () => store.forgetPhotos(new Set(files.names())),
    /** Puts the photos in order and goes on with the ones still to be read. */
    start() {
      // Nothing stays on disk without a place in the app: what no plan shows becomes a draft.
      for (const file of store.strayFiles(files.names())) {
        // Left by a reading that was interrupted: it can be made again from its photo.
        if (file.startsWith(SHEET) || file.startsWith(STRIPS)) { files.remove([file]); continue }
        try {
          store.addPhoto(file, imageType(files.head(file))[1], { createdAt: files.date(file) })
        } catch {
          console.error('not a photo:', file)
        }
      }
      store.adoptPhotos()
      for (const id of store.unreadPhotos()) reader.add(id)
      reader.start()
    },
  }
}
