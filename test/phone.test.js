import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from '../server/app.js'
import { setUp } from '../server/db.js'
import { createStore } from '../server/store.js'
import { pages } from '../android/pages.mjs'

/** The phone, as Bridge.java makes it, over a database in memory. */
function phone() {
  const db = new DatabaseSync(':memory:')
  const asked = []
  const query = (sql, values) => {
    asked.push(sql)
    try {
      const st = db.prepare(sql)
      if (!/^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql)) { const { changes, lastInsertRowid } = st.run(...JSON.parse(values)); return JSON.stringify({ changes, id: Number(lastInsertRowid) }) }
      const rows = st.all(...JSON.parse(values))
      const names = Object.keys(rows[0] ?? {})
      return JSON.stringify({ names, rows: rows.map((r) => names.map((n) => r[n])) })
    } catch (err) { return JSON.stringify({ error: err.message }) }
  }
  return { asked, query }
}
const real = phone()
globalThis.window = { android: real }
const { PhoneDatabase, statements } = await import('../android/web/js/database.js')

test('the pages of the phone: every module is there, and none needs a server', () => {
  const { files, texts } = pages(7)
  assert.ok(files['server/store.js'] && files['public/js/training.js'])
  assert.match(files['public/js/api.js'], /android\/web\/js\/api\.js$/)
  for (const name of Object.keys(files)) if (name.endsWith('.js')) assert.doesNotMatch(fs.readFileSync(files[name], 'utf8'), /from 'node:/, name)
  assert.ok(!Object.keys(files).some((name) => /sw\.js|index\.js|auth|manifest/.test(name)))
  assert.match(texts['index.html'], /src="\/v\/7\/public\/js\/app\.js"/)
  assert.doesNotMatch(texts['index.html'], /\{version\}|manifest/)
  // The modules in place of the ones of the site give the same things to the others.
  const given = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/^export (?:async )?(?:const|function|class) (\w+)/gm)].map((m) => m[1])
  for (const name of ['api', 'push', 'install', 'account']) {
    const own = given(files[`public/js/${name}.js`])
    for (const what of given(new URL(`../public/js/${name}.js`, import.meta.url))) if (!['useInstall', 'forget'].includes(what)) assert.ok(own.includes(what), `${name}.js: ${what}`)
  }
})

test('a script is cut into its statements', () => {
  assert.deepEqual(statements("CREATE TABLE a (b TEXT DEFAULT ';'); -- one; two\nINSERT INTO a VALUES ('it''s; - \"x\"');\n\n;  "), ["CREATE TABLE a (b TEXT DEFAULT ';')", "-- one; two\nINSERT INTO a VALUES ('it''s; - \"x\"')"])
})

test('the database of the phone answers as the one of the server', () => {
  const run = (db) => {
    const store = createStore(setUp(db))
    const plan = store.savePlan({ name: 'Scheda', startedOn: '2026-12-01', days: [{ name: 'A', items: [{ name: 'Panca piana', sets: 3, repsMin: 8, weights: [60], notes: 'gomiti “stretti”; 100%' }, { name: 'Curl manubri', scheme: [10, 8, 6], weights: [] }] }, { name: 'B', todo: true, items: [{ name: 'Leg press', sets: 4, repsMin: 8, repsMax: 10 }] }] })
    store.saveWorkout({ uid: 'w', days: [plan.days[0].id] })
    const { exerciseId } = store.workout('w').items[0]
    const sets = [{ uid: 'a', exerciseId, weight: 62.5, reps: 8 }]
    const items = [{ exerciseId: 3, label: 'Aggiunto', added: true, sets: 3, reps: 12 }, { exerciseId, label: 'Panca piana' }]
    for (const change of [{ sets }, { sets, items }, { finished: true }]) store.saveWorkout({ uid: 'w', known: true, ...change })
    store.savePlan({ name: 'Vecchia', startedOn: '2026-06-01', old: true, days: [{ name: 'A', items: [{ name: 'Panca piana', sets: 3, repsMin: 8, weights: [70] }] }] })
    store.savePause({ startedOn: '2026-08-01', endedOn: '2026-11-30' })
    assert.throws(() => store.savePlan({ name: '', days: [] }), /obbligatorio/)
    const still = JSON.stringify([store.state(), store.plan(plan.id, true), store.exerciseHistory(exerciseId), store.strengths(), store.workout('w')])
    return still.replace(/"\d{4}-\d\d-\d\dT[\d:.]+Z"/g, '"time"')
  }
  assert.equal(run(new PhoneDatabase()), run(new DatabaseSync(':memory:')))
  // Asked once: what is read again comes from the page, until something is written.
  const db = new PhoneDatabase()
  const before = real.asked.length
  const all = () => db.prepare('SELECT * FROM body WHERE kg > ?').all(50)
  all().push('changed by who asked')
  assert.deepEqual(all(), [])
  assert.equal(real.asked.length, before + 1)
  db.prepare('INSERT INTO body VALUES (?, ?)').run('2026-12-23', 70.5)
  assert.deepEqual(all(), [{ date: '2026-12-23', kg: 70.5 }])
  assert.throws(() => db.prepare('SELECT 1 FROM nowhere').all(), /no such/)
})

test('the same requests, with or without a server around', async () => {
  const kept = new Map()
  const files = { names: () => [...kept.keys()], head: (n) => kept.get(n).subarray(0, 12), date: () => '2026-12-01T10:00:00.000Z', save: async (n, d) => { kept.set(n, d) }, remove: (names) => names.forEach((n) => kept.delete(n)) }
  let read
  const app = createApp({ db: setUp(new DatabaseSync(':memory:')), files, look: (names, words) => { read = { names, words }; return { answer: new Promise(() => {}), stop() {} } }, rests: { key: 'k', set() {} }, version: () => '7' })
  const ask = (method, path, body) => app.call(method, new URL(path, 'http://phone'), { json: async () => body, bytes: async () => body })
  app.start()
  assert.equal((await ask('GET', '/api/state')).version, '7')
  await assert.rejects(ask('GET', '/api/nothing'), { status: 404 })
  await assert.rejects(ask('POST', '/api/photos', new Uint8Array([1, 2, 3])), { status: 415 })
  assert.equal(kept.size, 0)
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 1])
  const { id } = await ask('POST', '/api/photos?taken=2026-11-30T10:00:00Z', jpeg)
  assert.equal(kept.size, 1)
  assert.equal(read.names.photo, app.picture(id, new URLSearchParams('foglio')).name)
  assert.ok(read.words.names.length > 500 && read.words.sets.length > 500)
  assert.throws(() => app.picture(id, new URLSearchParams('righe')), { status: 404 })
  // A copy without the photos: nothing is left of them, and nothing breaks.
  kept.clear()
  app.forgetPhotos()
  assert.equal((await ask('GET', '/api/state')).drafts.length, 0)
})
