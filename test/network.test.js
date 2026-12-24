import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { api, connection, forget, kept } from '../public/js/api.js'

/** The Cache Storage of a browser, for what the app does with it. */
function storage(fetch) {
  const all = new Map()
  const key = (request) => { const { pathname } = new URL(request.url ?? request, 'http://gym'); return pathname }
  const cache = (name) => ({
    match: async (r) => all.get(name)?.get(key(r))?.clone(),
    put: async (r, res) => { all.get(name).set(key(r), res) },
    async addAll(list) {
      const got = await Promise.all(list.map((r) => fetch(r)))
      if (got.some((r) => !r.ok)) throw new TypeError('not all of them')
      list.forEach((r, n) => all.get(name).set(key(r), got[n]))
    },
  })
  return {
    all,
    open: async (name) => { if (!all.has(name)) all.set(name, new Map()); return cache(name) },
    keys: async () => [...all.keys()],
    delete: async (name) => all.delete(name),
    async match(r) { for (const name of all.keys()) { const found = await cache(name).match(r); if (found) return found } },
  }
}

test('without a network what was seen answers, and what is to be saved is said to wait', async (t) => {
  let answer
  t.mock.method(globalThis, 'fetch', async () => answer())
  globalThis.caches = storage()
  const json = (value, status = 200) => () => new Response(JSON.stringify(value), { status })
  const seen = []
  const stop = connection.watch((what) => seen.push(what))

  answer = json({ sessions: [1] })
  assert.deepEqual(await api('GET', 'exercises/7/history'), { sessions: [1] })
  answer = json({ plan: 'Scheda' })
  await api('GET', 'state', undefined, { fresh: true })
  answer = json([{ id: 1 }])
  await api('GET', 'drafts/1')

  // Nothing comes; something that is not from the app; half an answer.
  for (const [nothing, message] of [
    [() => { throw new TypeError('Failed to fetch') }, 'Connessione assente.'],
    [() => new Response('<h1>Bad gateway</h1>', { status: 502 }), 'Server non raggiungibile.'],
    [() => ({ status: 200, ok: true, text: async () => { throw new TypeError('network error') } }), 'Connessione assente.'],
    [() => ({ type: 'opaqueredirect', status: 0, ok: false, text: async () => '' }), 'Accesso scaduto.'],
  ]) {
    answer = nothing
    assert.deepEqual(await api('GET', 'exercises/7/history'), { sessions: [1] })
    await assert.rejects(api('GET', 'state', undefined, { fresh: true }), { message, waits: true })
    await assert.rejects(api('GET', 'drafts/1'), { message, waits: true })
    await assert.rejects(api('POST', 'workouts', {}), { message, waits: true })
  }
  assert.deepEqual(await kept('state'), { plan: 'Scheda' })
  assert.equal(await kept('drafts/1'), null)

  // The server says no: there is nothing to wait for.
  answer = json({ error: 'Peso: campo obbligatorio.' }, 400)
  await assert.rejects(api('POST', 'workouts', {}), (err) => err.message === 'Peso: campo obbligatorio.' && err.status === 400 && !err.waits)
  answer = () => new Response('oops', { status: 500 })
  await assert.rejects(api('GET', 'state', undefined, { fresh: true }), { message: 'Errore del server. Riprova.', status: 500 })
  stop()
  assert.deepEqual(seen, ['offline', 'server', 'offline', 'login', null])

  await forget()
  assert.equal(await kept('state'), null)
})

/** public/sw.js in front of a server; site: what that answers now, for a path. */
function worker() {
  const on = {}
  const site = { fetch: null, asked: [] }
  const fetch = async (r) => { const path = new URL(r.url ?? r, 'http://gym').pathname; site.asked.push(path); return site.fetch(path) }
  const caches = storage(fetch)
  const timers = []
  const self = { addEventListener: (name, fn) => { on[name] = fn }, skipWaiting: async () => {}, clients: { claim: async () => {} } }
  vm.runInNewContext(fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, caches, fetch, URL, location: { origin: 'http://gym' }, setTimeout: (fn, ms, ...given) => timers.push([ms, () => fn(...given)]) })
  /** What the page gets for a request, once also what goes on behind it is over. */
  async function ask(path, { mode = 'cors', method = 'GET' } = {}) {
    let given
    const behind = []
    on.fetch({ request: { url: `http://gym${path}`, method, mode }, respondWith: (r) => { given = r }, waitUntil: (p) => behind.push(p) })
    if (!given) return 'not touched'
    return { res: Promise.resolve(given).then((r) => (r.type === 'opaqueredirect' ? 'login' : r.text())), behind: Promise.all(behind) }
  }
  const install = () => { let done; on.install({ waitUntil: (p) => { done = p } }); return done }
  return { ask, caches, install, site, timers }
}
const page = (version) => {
  const files = [`/v/${version}/js/app.js`, `/v/${version}/style.css`, '/fonts/one.woff2']
  return (path) => {
    if (path === '/') return basic(`<script type="module" src="/v/${version}/js/app.js">`)
    if (path === `/v/${version}/files.json`) return basic(JSON.stringify(files))
    if (files.includes(path)) return basic(`${path} ${version}`)
    return new Response('?', { status: 404 })
  }
}
/** As a browser marks what comes from the same site. */
const basic = (text, init) => { const res = new Response(text, init); const mark = (r) => { Object.defineProperty(r, 'type', { value: 'basic' }); const { clone } = r; r.clone = () => mark(clone.call(r)); return r }; return mark(res) }
const down = () => { throw new TypeError('Failed to fetch') }

test('a version of the pages is kept whole, and opens without a network', async () => {
  const { ask, caches, install, site, timers } = worker()
  await caches.open('dati')
  await caches.open('palestra') // of the worker before this one
  site.fetch = page('one')
  await install()
  assert.deepEqual(await caches.keys(), ['dati', 'palestra-one'])
  const open = async (path = '/') => (await ask(path, { mode: 'navigate' })).res

  site.fetch = down
  assert.match(await open(), /v\/one/)
  assert.equal(await (await ask('/v/one/style.css')).res, '/v/one/style.css one')
  assert.equal(await ask('/api/state'), 'not touched')
  // Kept files are not asked for again; an error page of who stands in between is not the app.
  site.fetch = page('one')
  site.asked.length = 0
  await (await ask('/v/one/js/app.js')).res
  assert.deepEqual(site.asked, [])
  site.fetch = () => basic('Bad gateway', { status: 502 })
  assert.match(await open(), /v\/one/)

  // An update that stops halfway leaves the version before; the login takes its place only on the screen.
  const two = page('two')
  site.fetch = (path) => (path.endsWith('style.css') ? down() : two(path))
  let asked = await ask('/', { mode: 'navigate' })
  assert.match(await asked.res, /v\/two/)
  await asked.behind
  site.fetch = down
  assert.match(await open(), /v\/one/)
  site.fetch = () => ({ type: 'opaqueredirect', ok: false, status: 0, clone() { return this } })
  asked = await ask('/', { mode: 'navigate' })
  assert.equal(await asked.res, 'login')
  await asked.behind
  site.fetch = two
  asked = await ask('/', { mode: 'navigate' })
  await asked.res
  await asked.behind
  assert.deepEqual(await caches.keys(), ['dati', 'palestra-two'])
  site.fetch = down
  assert.equal(await (await ask('/v/two/style.css')).res, '/v/two/style.css two') // the half that was missing

  // Three seconds of patience, but for who has to log in.
  site.fetch = () => new Promise(() => {})
  asked = await ask('/', { mode: 'navigate' })
  await new Promise(setImmediate)
  const [ms, ring] = timers.at(-1)
  ring()
  assert.equal(ms, 3000)
  assert.match(await asked.res, /v\/two/)
  const { length } = timers
  await ask('/?accesso', { mode: 'navigate' })
  await new Promise(setImmediate)
  assert.equal(timers.length, length)
})
