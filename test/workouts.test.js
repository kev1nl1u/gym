import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { openDb } from '../server/disk.js'
import { setUp } from '../server/db.js'
import { createStore } from '../server/store.js'
import { arrange, moveTurn, turnsOf } from '../public/js/shared.js'
import { createWorkouts } from '../public/js/workouts.js'

const HOUR = 3_600_000
const iso = (time) => new Date(time).toISOString()
/** A sheet with a pyramid, 70-70-60-50 for 6-6-8-10, equal sets and the abs apart. */
function gym() {
  const store = createStore(openDb(':memory:'))
  const plan = store.savePlan({ name: 'Scheda', days: [
    { name: 'Petto', items: [{ name: 'Chest press', scheme: [6, 6, 8, 10], weights: [70, 70, 60, 50] }, { name: 'Croci manubri', sets: 3, repsMin: 12, repsMax: 12, weights: [15] }] },
    { name: 'Addome', items: [{ name: 'Crunch', sets: 3, repsMin: 20 }] }] })
  const day = (n = 0) => store.state().plan.days[n]
  const [press, flies] = day().items
  const set = (item, weight, reps, more) => ({ exerciseId: item.exerciseId, label: item.label, key: item.key, weight, reps, ...more })
  return { store, plan, day, press, flies, set, pyramid: [[70, 6], [70, 6], [60, 8], [50, 10]].map(([kg, reps]) => set(press, kg, reps)) }
}
const lifted = (w) => w.sets.map((s) => `${s.weight}×${s.reps}`).join(' ')

test('a workout that arrives late and twice: once, in order, with its own times', () => {
  const { store, day, pyramid } = gym()
  const from = Date.now() - 5 * HOUR
  const sets = pyramid.map((s, n) => ({ ...s, uid: `s${n}`, at: iso(from + (n + 1) * 10 * 60_000) }))
  const all = { uid: 'late', days: [day().id], startedAt: iso(from), sets, finished: true }
  for (const _ of [1, 2]) assert.deepEqual(store.saveWorkout(all), { over: true, refused: {} })
  const [w, ...others] = store.history()
  assert.deepEqual([others.length, w.uid, w.sets, w.date], [0, 'late', 4, iso(from)])
  // It ended with its last set, not when it was sent.
  assert.equal(Date.parse(w.finished) - Date.parse(w.date), 40 * 60_000)
  assert.equal(lifted(store.workout('late')), '70×6 70×6 60×8 50×10')
  assert.equal(store.state().open, null)
  // A time that makes no sense is the one it arrives at.
  store.saveWorkout({ uid: 'odd', startedAt: '1970-01-01', sets: [{ ...pyramid[0], uid: 'x', at: 'ieri' }] })
  assert.ok(Date.now() - Date.parse(store.workout('odd').startedAt) < 5000)
  assert.ok(Date.now() - Date.parse(store.workout('odd').sets[0].at) < 5000)
})

test('the sets of a workout that is over can be corrected, added and taken away', () => {
  const { store, day, press, set, pyramid } = gym()
  const from = Date.now() - 24 * HOUR
  store.saveWorkout({ uid: 'w', days: [day().id], startedAt: iso(from), sets: pyramid.map((s, n) => ({ ...s, uid: `s${n}`, at: iso(from + HOUR) })), finished: true })
  const change = (more) => store.saveWorkout({ uid: 'w', known: true, ...more })
  change({ sets: [set(press, 72.5, 6, { uid: 's1' })] })
  change({ removed: ['s3'], sets: [set(press, 55, 9, { uid: 'new', at: iso(from + HOUR) })] })
  assert.equal(lifted(store.workout('w')), '70×6 72.5×6 60×8 55×9')
  assert.equal(store.history()[0].finished, iso(from + HOUR))
  assert.deepEqual(store.exerciseHistory(press.exerciseId).sessions.map((s) => s.sets.map((x) => x.weight)), [[70, 72.5, 60, 55]]) // progress follows
  // One that cannot be is said, and does not stop the others.
  const { refused } = change({ sets: [set(press, 5000, 6, { uid: 's0' }), set(press, 65, 7, { uid: 's2' })] })
  assert.match(refused.s0, /^Peso: inserisci un numero tra 0 e 1000/)
  assert.equal(lifted(store.workout('w')), '70×6 72.5×6 65×7 55×9')
  // Nothing left of it.
  change({ removed: ['s0', 's1', 's2', 'new'] })
  assert.equal(store.history().length, 0)
  assert.throws(() => change({ sets: [set(press, 70, 6, { uid: 'z' })] }), { status: 404 })
})

test('one workout at a time: another one ends the one before', () => {
  const { store, day, pyramid } = gym()
  const from = Date.now() - 2 * HOUR
  store.saveWorkout({ uid: 'mistake', days: [day(1).id] })
  store.saveWorkout({ uid: 'first', days: [day().id], startedAt: iso(from), sets: [{ ...pyramid[0], uid: 'a', at: iso(from + HOUR) }] })
  assert.equal(store.state().open, 'first') // the empty one is gone
  store.saveWorkout({ uid: 'second', days: [day().id] })
  assert.equal(store.state().open, 'second')
  assert.deepEqual(store.history().map((w) => [w.uid, w.finished]), [['first', iso(from + HOUR)]])
  // One sent once it was over leaves alone the one going on.
  store.saveWorkout({ uid: 'older', startedAt: iso(from - 24 * HOUR), sets: [{ ...pyramid[0], uid: 'b', at: iso(from - 23 * HOUR) }], finished: true })
  assert.equal(store.state().open, 'second')
})

test('workouts of the versions before get a code, and end with their last set', () => {
  const db = new DatabaseSync(':memory:')
  createStore(setUp(db))
  db.exec(`DROP INDEX workouts_uid; ALTER TABLE workouts DROP COLUMN uid; PRAGMA user_version = 10;
    INSERT INTO workouts VALUES (1, 'Dimenticato', '2026-12-23T17:00:00.000Z', '2026-12-24T14:24:00.000Z'), (2, 'In corso', '2026-12-24T17:00:00.000Z', NULL);
    INSERT INTO sets (uid, workout_id, exercise_id, weight, reps, created_at) VALUES ('a', 1, 1, 60, 8, '2026-12-23T18:05:00.000Z');`)
  const store = createStore(setUp(db))
  const [w] = store.history()
  assert.deepEqual([w.name, w.finished], ['Dimenticato', '2026-12-23T18:05:00.000Z'])
  assert.match(w.uid, /^[0-9a-f]{32}$/)
  assert.equal(store.workout(store.state().open).name, 'In corso')
})

test('the exercises of a workout in another order, the ones done in turn always together', () => {
  const list = [{ key: 'a' }, { key: 'b', linked: true }, { key: 'c' }, { key: 'd' }]
  const show = (items) => items.map((i) => i.key).join('')
  assert.deepEqual(turnsOf(list).map(show), ['a', 'bc', 'd'])
  assert.deepEqual(['a', 'b', 'c', 'd'].map((key) => show(moveTurn(list, key, 0))), ['abcd', 'bcad', 'bcad', 'dabc'])
  assert.deepEqual([1, 2, 9].map((to) => show(moveTurn(list, 'a', to))), ['bcad', 'bcda', 'bcda'])
  // As it was saved, even if one was linked, taken off or added since then.
  assert.deepEqual([['d', 'a', 'b', 'c'], ['c', 'd', 'a', 'b'], ['d', 'x', 'a'], []].map((keys) => show(arrange(list, keys))), ['dabc', 'bcda', 'dabc', 'abcd'])
  assert.deepEqual(turnsOf([]), [])
})

test('a workout keeps its own order and the exercises added to it, the sheet its own', () => {
  const { store, day, press, flies, set } = gym()
  const id = (name) => store.state().exercises.find((e) => e.name === name).id
  const labels = (uid = 'w') => store.workout(uid).items.map((i) => i.label)
  const place = (...items) => store.saveWorkout({ uid: 'w', days: [day().id], items })
  const pulley = { exerciseId: id('Pulley'), label: 'Pulley basso', added: true, sets: 4, reps: 8, timed: false }
  const plank = { exerciseId: id('Plank'), label: 'Plank', added: true, sets: 2, reps: 40, timed: true }
  place(pulley, flies, plank, press)
  assert.deepEqual(labels(), ['Pulley basso', 'Croci manubri', 'Plank', 'Chest press'])
  const [first, , held] = store.workout('w').items
  assert.deepEqual([first.free, first.sets, first.repsMin, first.repsMax, first.timed], [true, 4, 8, 8, false])
  assert.deepEqual([held.sets, held.repsMax, held.timed, held.equipment], [2, 40, true, 'corpo'])
  assert.deepEqual(day().items.map((i) => i.label), ['Chest press', 'Croci manubri'])

  // One taken away again, the others moved; a day that joins later goes to the end, and so does an exercise recorded without its place.
  place(press, pulley, flies)
  store.saveWorkout({ uid: 'w', known: true, days: [day(1).id], sets: [set({ exerciseId: id('Squat'), label: 'Squat' }, 60, 8, { uid: 's' })] })
  assert.deepEqual(labels(), ['Chest press', 'Pulley basso', 'Croci manubri', 'Crunch', 'Squat'])

  // The next time it is asked for as many sets, with the weight that follows from this one.
  store.saveWorkout({ uid: 'w', known: true, sets: [1, 2, 3, 4].map((n) => ({ ...pulley, uid: `p${n}`, weight: 40, reps: 8 })), finished: true })
  assert.deepEqual(store.state().exercises.find((e) => e.name === 'Pulley').usual, { sets: 4, reps: 8, timed: false })
  assert.deepEqual(store.state().exercises.find((e) => e.name === 'Chest press').usual, { sets: 4, reps: 10, timed: false }) // from its sheet
  const again = store.suggestFor(pulley.exerciseId, { label: 'Pulley basso', sets: 4, reps: 8 })
  assert.deepEqual([again.followed, again.suggestion.weights, again.key], [true, [40], `${pulley.exerciseId}|Pulley basso`])
  assert.match(again.suggestion.reason, /Per 45 kg servono \d+ ripetizioni/)
  assert.ok(store.suggestFor(pulley.exerciseId, { sets: 4, reps: 4 }).suggestion.weights[0] > 40)
  assert.throws(() => store.suggestFor(pulley.exerciseId, { sets: 40, reps: 8 }), /^HttpError|Serie/)
  assert.throws(() => store.suggestFor(999999, {}), { status: 404 })
  assert.throws(() => place({ ...pulley, reps: 0 }), /Ripetizioni/)

  // One of another day of the sheet, that nobody has recorded yet: its weight is written there. It stays the same once it is in the workout.
  store.savePlan({ name: 'Due', days: [{ name: 'A', items: [{ name: 'Leg press', sets: 4, repsMin: 8, weights: [100] }] }, { name: 'B', items: [{ name: 'Squat', sets: 3, repsMin: 8 }] }] })
  const wanted = { label: 'Leg press', sets: 4, reps: 8 }
  assert.deepEqual(store.suggestFor(id('Leg press'), wanted).suggestion.weights, [100])
  store.saveWorkout({ uid: 'b', days: [store.state().plan.days[1].id], items: [{ exerciseId: id('Leg press'), added: true, ...wanted }] })
  assert.deepEqual(store.workout('b').items[0].suggestion.weights, [100])

  // A name that goes to another exercise keeps its place; an exercise that nobody has done can still be deleted.
  store.moveLabel(pulley.exerciseId, { label: 'Pulley basso', to: id('Row machine') })
  assert.deepEqual(store.workout('w').items[1].name, 'Row machine')
  assert.equal(labels()[1], 'Pulley basso')
  const own = store.createExercise({ name: 'Mio', muscle: 'petto', equipment: 'cavo' })
  store.saveWorkout({ uid: 'x', items: [{ exerciseId: own.id, label: 'Mio', added: true, sets: 3, reps: 10 }, { exerciseId: 999999, label: 'Altro', added: true }, pulley] })
  assert.deepEqual(labels('x'), ['Mio', 'Pulley basso'])
  store.deleteExercise(own.id)
  assert.deepEqual(labels('x'), ['Pulley basso'])
})

test('what is done first does not change the weights still to do', () => {
  const store = createStore(openDb(':memory:'))
  const names = ['Leg extension', 'Leg press', 'Leg curl', 'Calf machine']
  const sheet = (startedOn, weights) => store.savePlan({ name: startedOn, startedOn, days: [{ name: 'Gambe', items: names.map((name, n) => ({ name, sets: 3, repsMin: 10, weights: weights ? [weights[n]] : [] })) }] })
  sheet('2026-01-10', [40, 100, 35, 80])
  sheet('2026-04-10', [45, 110, 40, 90])
  sheet('2026-07-10')
  const day = () => store.state().plan.days[0]
  const before = day().items.map((i) => i.suggestion.weights[0])
  const work = (uid, ...done) => store.saveWorkout({ uid, days: [day().id], sets: done.flatMap(([n, weight]) => [1, 2, 3].map((k) => ({ uid: `${uid}${n}${k}`, exerciseId: day().items[n].exerciseId, label: names[n], weight, reps: 10 }))) })
  work('today', [0, 25], [2, 20]) // a bad day
  assert.deepEqual(store.workout('today').items.map((i) => i.suggestion.weights[0]), before)
  const about = { workout: 'today', sets: 3, reps: 10 }
  const squat = store.state().exercises.find((e) => e.name === 'Hack squat').id
  const added = store.suggestFor(squat, about).suggestion.weights[0]
  // The next one knows of it.
  store.saveWorkout({ uid: 'today', known: true, finished: true })
  const then = store.suggestFor(squat, { ...about, workout: 'another' }).suggestion.weights[0]
  assert.ok(then < added, `${added} -> ${then}`)
})

/** The page of a device in front of that server. net: 'on', 'off', or 'deaf' when the answers get lost on the way back; meanwhile: what happens before one arrives. */
function device(store, storage = new Map()) {
  const net = { is: 'on', asked: 0 }
  const reach = async (what) => {
    net.asked++
    await null
    if (net.is === 'off') throw Object.assign(new Error('Connessione assente.'), { waits: true })
    const said = JSON.parse(JSON.stringify(what()))
    if (net.is === 'deaf') throw Object.assign(new Error('Connessione assente.'), { waits: true })
    return said
  }
  const open = () => createWorkouts({
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    post: (b) => reach(() => store.saveWorkout(JSON.parse(JSON.stringify(b)))),
    get: async (uid) => {
      const said = await reach(() => store.workout(uid))
      const { meanwhile } = net
      net.meanwhile = null
      await meanwhile?.()
      return said
    },
  })
  return { net, open, storage, page: open() }
}
const going = (page) => page.list().find((w) => !w.finishedAt)

test('a workout without network is sent by itself, in order, when there is one', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { store, day, pyramid, flies, set } = gym()
  const { net, page, storage, open } = device(store)
  net.is = 'off'
  page.begin(day())
  for (const s of pyramid.slice(0, 2)) page.add(going(page), [s])
  await page.flush()
  assert.equal(store.state().open, null)
  assert.equal(lifted(going(page)), '70×6 70×6')

  // The page is closed and opened again, still without network.
  const again = open()
  assert.equal(lifted(going(again)), '70×6 70×6')
  await again.wake()
  again.add(going(again), [pyramid[2]])
  await again.flush()
  net.is = 'on'
  t.mock.timers.tick(15_000)
  await again.flush()
  assert.equal(lifted(store.workout(going(again).uid)), '70×6 70×6 60×8')
  assert.ok(going(again).sets.every((s) => s.sent))

  // One while another is on its way.
  again.add(going(again), [pyramid[3]])
  await null
  again.add(going(again), [set(flies, 15, 12)])
  await again.flush()
  const { uid } = going(again)
  assert.equal(lifted(store.workout(uid)), '70×6 70×6 60×8 50×10 15×12')
  again.finish(going(again))
  await again.flush()
  assert.deepEqual([again.list(), storage.size, store.state().open, again.isOver(uid)], [[], 0, null, true])
  // As if the network had always been there: the pyramid is whole, and the next time starts from it.
  assert.match(day().items[0].suggestion.reason, /^Ultima volta: 70 × 6, 70 × 6, 60 × 8, 50 × 10\. Completato/)
})

test('order and added exercises are kept without network, and sent as they are at the end', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { store, day, press, flies, set } = gym()
  const { net, page, open, storage } = device(store)
  const labels = (w) => w.items.map((i) => i.label).join(', ')
  const own = (name, more) => ({ ...flies, exerciseId: store.state().exercises.find((e) => e.name === name).id, label: name, key: name, free: true, sets: 2, repsMin: 5, repsMax: 5, ...more })
  // Put in order before starting: it goes with the workout. As it is on the sheet there is nothing to say.
  for (const [items, sent] of [[[flies, press], true], [undefined, false]]) {
    page.begin(day(), items)
    assert.equal(going(page).moved, sent)
    await page.flush()
    assert.equal(labels(store.workout(going(page).uid)), sent ? 'Croci manubri, Chest press' : 'Chest press, Croci manubri')
    page.finish(going(page))
    await page.flush()
  }
  // The same without network, with one more.
  net.is = 'off'
  page.begin(day(), [flies, press, own('Squat')])
  page.arrange(going(page), [own('Pulley'), ...going(page).items])
  await page.flush()
  const again = open()
  assert.equal(labels(going(again)), 'Pulley, Croci manubri, Chest press, Squat')
  again.arrange(going(again), going(again).items.filter((i) => i.label !== 'Squat'))
  again.add(going(again), [set(flies, 15, 12)])
  net.is = 'on'
  await again.flush()
  const { uid } = going(again)
  assert.equal(labels(store.workout(uid)), 'Pulley, Croci manubri, Chest press')
  assert.deepEqual(store.workout(uid).items[0].sets, 2)
  // The abs join after it was sent: at the end, there as here.
  again.join(going(again), day(1))
  await again.flush()
  await again.wake()
  assert.equal(labels(going(again)), 'Pulley, Croci manubri, Chest press, Crunch')

  // Moved once more while the one before is on its way: the last order is the one that stays, and a set after it says nothing about the order.
  again.arrange(going(again), moveTurn(going(again).items, press.key, 0))
  await null
  again.arrange(going(again), moveTurn(going(again).items, press.key, 9))
  await again.flush()
  assert.equal(labels(store.workout(uid)), 'Pulley, Croci manubri, Crunch, Chest press')
  assert.equal(going(again).moved, false)
  // The answer gets lost, and the page is closed.
  net.is = 'deaf'
  again.arrange(going(again), moveTurn(going(again).items, press.key, 0))
  await again.flush()
  net.is = 'on'
  const last = open()
  await last.wake()
  assert.equal(labels(going(last)), 'Chest press, Pulley, Croci manubri, Crunch')
  last.finish(going(last))
  await last.flush()
  assert.deepEqual([last.list().length, storage.size, labels(store.workout(uid))], [0, 0, 'Chest press, Pulley, Croci manubri, Crunch'])

  // One forgotten, added once it was over.
  const w = page.arrange(store.workout(uid), [...store.workout(uid).items, own('Squat')])
  page.add(w, [{ ...set(own('Squat'), 60, 5), key: 'x' }], w.finishedAt)
  await page.flush()
  assert.deepEqual([labels(store.workout(uid)).endsWith('Squat'), lifted(store.workout(uid)), store.state().open], [true, '15×12 60×5', null])
})

test('an answer that gets lost, corrections and second thoughts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { store, day, pyramid, set, press } = gym()
  const { net, page } = device(store)
  net.is = 'deaf'
  page.begin(day())
  page.add(going(page), pyramid.slice(0, 2))
  await page.flush()
  const { uid } = going(page)
  assert.equal(lifted(store.workout(uid)), '70×6 70×6') // it is there, but nobody knows
  const [first, second] = going(page).sets
  page.correct(going(page), first.uid, { weight: 72.5, reps: 5 })
  page.drop(going(page), second.uid)
  net.is = 'on'
  await page.flush()
  page.add(going(page), [set(press, 60, 8)])
  page.join(going(page), day(1))
  await page.flush()
  const w = store.workout(uid)
  assert.deepEqual([lifted(w), w.name, w.items.map((i) => i.label)], ['72.5×5 60×8', 'Petto + Addome', ['Chest press', 'Croci manubri', 'Crunch']])
  assert.deepEqual(going(page).items.map((i) => i.key), w.items.map((i) => i.key))

  // A set that cannot be stays here, said as such, until it is put right.
  page.add(going(page), [set(press, 5000, 8)])
  await page.flush()
  const bad = going(page).sets.at(-1)
  assert.match(bad.refused, /^Peso/)
  assert.equal(store.workout(uid).sets.length, 2)
  const { asked } = net
  await page.flush()
  assert.equal(net.asked, asked) // not asked again as it is
  page.correct(going(page), bad.uid, { weight: 50, reps: 8 })
  await page.flush()
  assert.equal(lifted(store.workout(uid)), '72.5×5 60×8 50×8')

  // Not even when the workout is looked at again, or ended: only putting it right sends it.
  page.add(going(page), [set(press, 5000, 8)])
  await page.wake()
  await page.wake()
  assert.deepEqual([going(page).sets.length, store.workout(uid).sets.length], [4, 3])
  page.finish(going(page))
  await page.flush()
  const [left] = page.list()
  assert.deepEqual([store.state().open, left.uid, Boolean(left.finishedAt)], [null, uid, true])
  page.correct(left, left.sets.at(-1).uid, { weight: 45, reps: 8 })
  await page.flush()
  assert.deepEqual([page.list().length, lifted(store.workout(uid))], [0, '72.5×5 60×8 50×8 45×8'])

  // Started and left empty: nothing remains, neither there nor here.
  await page.flush()
  page.begin()
  page.finish(going(page))
  await page.flush()
  page.begin()
  await page.flush()
  page.finish(going(page))
  await page.flush()
  assert.deepEqual([page.list().length, store.history().length, store.state().open], [0, 1, null])
})

test('a finished workout is corrected from any device, also without network', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { store, day, pyramid } = gym()
  const from = Date.now() - 24 * HOUR
  store.saveWorkout({ uid: 'w', days: [day().id], startedAt: iso(from), sets: pyramid.map((s, n) => ({ ...s, uid: `s${n}`, at: iso(from + HOUR) })), finished: true })
  const { net, page } = device(store)
  net.is = 'off'
  let w = page.correct(store.workout('w'), 's0', { weight: 75, reps: 6 })
  w = page.add(w, [pyramid[3]], w.finishedAt)
  w = page.drop(w, 's1')
  assert.equal(lifted(w), '75×6 60×8 50×10 50×10')
  await page.flush()
  assert.deepEqual([page.list().length, going(page)], [1, undefined])
  net.is = 'on'
  await page.flush()
  assert.equal(lifted(store.workout('w')), '75×6 60×8 50×10 50×10')
  assert.deepEqual([page.list().length, store.history()[0].finished], [0, iso(from + HOUR)])
  // After it was sent, one more on what is on the screen.
  page.correct(w, 's3', { weight: 52.5, reps: 10 })
  await page.flush()
  assert.equal(lifted(store.workout('w')), '75×6 60×8 52.5×10 50×10')
})

test('two devices on the same workout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { store, plan, day, pyramid, press } = gym()
  const phone = device(store)
  const desk = device(store)
  phone.page.begin(day())
  phone.page.add(going(phone.page), [pyramid[0]])
  await phone.page.flush()
  const { uid } = going(phone.page)
  desk.page.take(store.workout(uid))
  desk.page.add(going(desk.page), [pyramid[1]])
  await desk.page.flush()
  // The sheet is corrected at the desk meanwhile; and the phone adds an exercise, in front of the others.
  store.savePlan({ ...plan, days: plan.days.map((d) => ({ ...d, items: d.items.map((i) => (i.label === 'Croci manubri' ? { ...i, weights: [17] } : i)) })) }, plan.id)
  const squat = store.suggestFor(store.state().exercises.find((e) => e.name === 'Squat').id, { sets: 3, reps: 5 })
  phone.page.arrange(going(phone.page), [squat, ...going(phone.page).items])
  await phone.page.wake()
  assert.equal(lifted(going(phone.page)), '70×6 70×6')
  const shown = (page) => going(page).items.map((i) => [i.label, i.sets, i.suggestion.weights.at(0)])
  assert.deepEqual(shown(phone.page), [['Squat', 3, squat.suggestion.weights[0]], ['Chest press', 4, 70], ['Croci manubri', 3, 17]])
  // The desk sees it, and puts it at the end: the last word is the one that counts.
  await desk.page.wake()
  assert.deepEqual(shown(desk.page), shown(phone.page))
  desk.page.arrange(going(desk.page), moveTurn(going(desk.page).items, squat.key, 2))
  await desk.page.flush()
  await phone.page.wake()
  assert.deepEqual(shown(phone.page).map(([label]) => label), ['Chest press', 'Croci manubri', 'Squat'])

  // What the phone does, and sends, while the answer is on its way is not lost.
  phone.net.meanwhile = async () => {
    phone.page.add(going(phone.page), [pyramid[2]])
    await phone.page.flush()
  }
  await phone.page.wake()
  assert.equal(lifted(going(phone.page)), '70×6 70×6 60×8')
  assert.equal(lifted(store.workout(uid)), '70×6 70×6 60×8')

  // Ended at the desk.
  desk.page.finish(going(desk.page))
  await desk.page.flush()
  await phone.page.wake()
  assert.deepEqual([phone.page.list().length, phone.page.isOver(uid)], [0, true])

  // Deleted at the desk: gone from the phone too, but not what the phone has done since.
  for (const more of [[], [pyramid[1]]]) {
    phone.page.begin(day())
    phone.page.add(going(phone.page), [pyramid[0]])
    await phone.page.flush()
    store.deleteWorkout(going(phone.page).uid)
    phone.net.is = 'off'
    if (more.length) phone.page.add(going(phone.page), more)
    await phone.page.flush()
    phone.net.is = 'on'
    await phone.page.wake()
    assert.equal(going(phone.page) ? lifted(store.workout(going(phone.page).uid)) : null, more.length ? '70×6 70×6' : null)
  }
  assert.equal(store.workout(store.state().open).items[0].exerciseId, press.exerciseId)
})

test('a workout nobody ended is over since its last set', async (t) => {
  const from = Date.parse('2026-12-23T17:00:00Z')
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: from })
  const { store, day, pyramid } = gym()
  const { page, open } = device(store)
  page.begin(day())
  t.mock.timers.setTime(from + HOUR)
  page.add(going(page), pyramid)
  await page.flush()
  // A long pause is not the end.
  t.mock.timers.setTime(from + 6 * HOUR)
  await page.wake()
  assert.ok(going(page))
  t.mock.timers.setTime(from + 21 * HOUR)
  const tomorrow = open()
  await tomorrow.wake()
  assert.deepEqual([tomorrow.list().length, store.state().open, store.history()[0].finished], [0, null, iso(from + HOUR)])
  // Left open on another device, with nothing in it.
  store.saveWorkout({ uid: 'empty', days: [day().id], startedAt: iso(from) })
  tomorrow.take(store.workout('empty'))
  await tomorrow.wake()
  assert.deepEqual([store.state().open, store.history().length], [null, 1])
})

test('what the server cannot take is said once, and tried again with the next set or by hand', async () => {
  const { store, day, pyramid } = gym()
  let broken = true
  const page = createWorkouts({ storage: null, get: async (uid) => store.workout(uid), post: async (b) => { if (broken) throw Object.assign(new Error('Errore del server. Riprova.'), { status: 500 }); return store.saveWorkout(b) } })
  page.begin(day())
  page.add(going(page), [pyramid[0]])
  await page.flush()
  assert.equal(going(page).error, 'Errore del server. Riprova.')
  broken = false
  page.add(going(page), [pyramid[1]])
  await page.flush()
  assert.deepEqual([going(page).error, lifted(store.workout(going(page).uid))], [null, '70×6 70×6'])
  broken = true
  page.add(going(page), [pyramid[2]])
  await page.flush()
  broken = false
  await page.retry()
  assert.equal(lifted(store.workout(going(page).uid)), '70×6 70×6 60×8')
})
