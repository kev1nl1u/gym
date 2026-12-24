import test from 'node:test'
import assert from 'node:assert/strict'
import { CATALOG, groupOf } from '../server/catalog.js'
import { suggest, total } from '../server/suggest.js'
import { createForecast } from '../server/forecast.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openDb } from '../server/disk.js'
import { rankExercises } from '../server/names.js'
import { expired } from '../server/backup.js'
import { createStore } from '../server/store.js'
import { pausedIn } from '../public/js/pauses.js'
import { lighter, lookUp, moveItem, plates, share, target as shown } from '../public/js/shared.js'

const ex = (name) => CATALOG.find((e) => e.name === name)
const now = Date.parse('2026-12-21T18:00:00Z')
const ago = (d) => new Date(now - d * 86_400_000).toISOString()
const target = (name, more = {}) => ({ exercise: ex(name), sets: 3, repsMin: 8, repsMax: 10, ...more })
const kg = (args) => suggest({ now, ...args }).weights
/** What was lifted before a sheet: [exercise, period, kg, repetitions, more] */
const lifted = (...rows) => createForecast(rows.map(([name, period, weight, reps, more = {}]) => ({
  exercise: { ...ex(name), muscle: groupOf(ex(name).muscle), id: name }, period, date: ago(1000 - period * 60), perSide: false, label: name, plan: `Scheda ${period}`, item: {}, sets: [{ weight, reps }], ...more,
})))
const did = (weight, reps, d = 5) => ({ date: ago(d), sets: reps.map((r) => ({ weight, reps: r })) })
/** A workout as the pages send it: when it begins, at every set, when it is over. */
const start = (store, dayId) => {
  const uid = crypto.randomUUID()
  store.saveWorkout({ uid, days: dayId ? [dayId] : [] })
  return store.workout(uid)
}
const lift = (store, w, ...sets) => store.saveWorkout({ uid: w.uid, known: true, sets })
const end = (store, w) => store.saveWorkout({ uid: w.uid, known: true, finished: true })
/** A day of the sheet in use, as it is before starting it. */
const today = (store, id) => store.state().plan.days.find((d) => d.id === id)

test('double progression', () => {
  const t = target('Panca piana')
  assert.deepEqual(suggest({ target: t, session: did(60, [10, 10, 10]), now }).weights, [62.5])
  assert.deepEqual(suggest({ target: t, session: did(60, [10, 9, 8]), now }).weights, [60])
  assert.deepEqual(suggest({ target: t, session: did(60, [6, 6, 6]), now }).weights, [57.5])
  assert.deepEqual(suggest({ target: t, session: did(60, [10]), now }).weights, [60]) // one set of three is not enough
  // The other sets were done with less: the weight was already too much.
  const mixed = { date: ago(5), sets: [60, 60, 55, 55].map((weight) => ({ weight, reps: 10 })) }
  assert.deepEqual(kg({ target: { ...t, sets: 4 }, session: mixed }), [60])
})

test('a step up only when the strength shown is enough for it', () => {
  const eight = (name, session, more) => suggest({ target: target(name, { repsMin: 8, repsMax: 8, ...more }), session, now })
  // From 20 to 25 kg is a quarter more: it would be up one day and down the next.
  const stay = eight('Pectoral machine', did(20, [8, 8, 8]))
  assert.deepEqual(stay.weights, [20])
  assert.match(stay.reason, /Completato\. Per 25 kg servono 15 ripetizioni\.$/)
  assert.deepEqual([12, 14, 15, 18].map((reps) => eight('Pectoral machine', did(20, [reps, reps, reps])).weights[0]), [20, 20, 25, 25])
  // Little more on a heavy one: as soon as every set is done.
  assert.deepEqual([eight('Leg press', did(100, [8, 8, 8])).weights, eight('Panca piana', did(60, [8, 8, 8])).weights], [[105], [62.5]])
  // By side the bar counts too: 42,5 instead of 40 is 105 kg instead of 100, but 10 instead of 7,5 on a curl bar is 30 instead of 25.
  const bySide = (name, weight) => eight(name, { ...did(weight, [8, 8, 8]), perSide: true }, { perSide: true }).weights
  assert.deepEqual([bySide('Panca piana', 40), bySide('French press', 7.5)], [[42.5], [7.5]])
  // Down only when a lighter weight is closer to the right one.
  assert.deepEqual([eight('Pulley', did(50, [7, 6, 6])).weights, eight('Pulley', did(100, [6, 6, 6])).weights], [[50], [95]])
})

test('break and new rep range', () => {
  assert.deepEqual(suggest({ target: target('Panca piana'), session: did(60, [10, 10, 10], 40), now }).weights, [52.5])
  const heavy = suggest({ target: target('Panca piana', { repsMin: 5, repsMax: 5 }), session: did(60, [12, 12, 12]), now })
  assert.equal(heavy.basis, 'conversione')
  assert.ok(heavy.weights[0] > 60 && heavy.weights[0] < 75)
})

test('new exercise: sheet, then similar ones, then body mass', () => {
  const forecast = lifted(['Panca piana', 1, 65, 7])
  const similar = suggest({ target: target('Panca inclinata manubri'), forecast, now })
  assert.equal(similar.basis, 'simili')
  assert.ok(similar.weights[0] >= 16 && similar.weights[0] <= 24, String(similar.weights))
  assert.equal(suggest({ target: target('Squat'), forecast, person: { mass: 75, sex: 'm', level: 'principiante' }, now }).basis, 'massa')
  assert.deepEqual(suggest({ target: target('Squat'), now }).weights, [])
  assert.deepEqual(suggest({ target: target('Squat', { weights: [50] }), forecast, now }).weights, [50])
  assert.deepEqual(suggest({ target: target('Trazioni'), now }).weights, [0])
  // Dumbbells go up by 1 kg until 20 and by 2 above.
  assert.deepEqual(suggest({ target: target('Alzate laterali'), session: did(8, [11, 11, 11]), now }).weights, [9])
  assert.deepEqual(suggest({ target: target('Curl manubri'), session: did(12, [10, 10, 10]), now }).weights, [13])
  assert.deepEqual(suggest({ target: target('Panca piana manubri'), session: did(22, [10, 10, 10]), now }).weights, [24])
})

test('a new sheet starts from the repetitions it asks', () => {
  const start = (forecast, name, more) => forecast.start({ ...target(name, { repsMin: 8, repsMax: 8, ...more }), exercise: { ...ex(name), id: name } }).weights
  const bench = lifted(['Panca piana', 1, 60, 8])
  assert.deepEqual(start(bench, 'Panca piana'), [60]) // same repetitions, same weight
  const by = [12, 10, 8, 6, 5, 3].map((reps) => start(bench, 'Panca piana', { repsMin: reps, repsMax: reps })[0])
  assert.deepEqual(by, [55, 57.5, 60, 62.5, 65, 70])
  // A pyramid: the heaviest set follows the formula, the others are lighter still.
  assert.deepEqual(start(bench, 'Panca piana', { scheme: [10, 8, 6, 4] }), [52.5, 57.5, 62.5, 67.5])
  // To exhaustion, slowly or without rest, the same repetitions take less weight.
  for (const more of [{ finish: { type: 'es', times: 2 } }, { finish: { type: 'isomix' } }, { finish: { type: 'drop', reps: 8, pct: 30 } }, { notes: 'Lento' }, { turn: true }, { hold: 2 }]) assert.ok(start(bench, 'Panca piana', more)[0] < 60, JSON.stringify(more))
  // Ten repetitions held for two seconds are like thirteen or fourteen: the longer, the less weight.
  assert.deepEqual([0, 1, 2, 3, 5].map((hold) => start(lifted(['Panca piana', 1, 100, 10]), 'Panca piana', { repsMin: 10, repsMax: 10, hold })[0]), [100, 95, 90, 85, 77.5])
  // The same technique as then changes nothing.
  assert.deepEqual(start(lifted(['Leg extension', 1, 55, 8, { item: { finish: { type: 'es', times: 2 } } }]), 'Leg extension', { finish: { type: 'es', times: 2 } }), [55])
  // By side: 20 on each side of a 20 kg bar is 60.
  assert.deepEqual(start(bench, 'Panca piana', { perSide: true }), [20])
  // Never less than on the sheet before, for the same work, even if the ones before were lighter.
  assert.deepEqual(start(lifted(['Lat machine', 1, 50, 8], ['Lat machine', 2, 50, 8], ['Lat machine', 3, 60, 8]), 'Lat machine'), [60])
  // Fewer repetitions never take less weight, whatever the sheets before say.
  const odd = lifted(['Lat machine', 1, 50, 5], ['Lat machine', 2, 47.5, 5], ['Lat machine', 3, 55, 5], ['Lat machine', 4, 70, 8], ['Panca piana', 5, 60, 8])
  const down = [15, 12, 10, 8, 6, 5, 3, 1].map((reps) => start(odd, 'Lat machine', { repsMin: reps, repsMax: reps })[0])
  assert.deepEqual(down, [...down].sort((a, b) => a - b))
  // Heavy and light on the same sheet: each like its own.
  const twice = lifted(['Lat machine', 1, 65, 5], ['Lat machine', 1, 40, 12])
  assert.deepEqual([start(twice, 'Lat machine', { repsMin: 5, repsMax: 5 }), start(twice, 'Lat machine', { repsMin: 12, repsMax: 12 })].map(([kg]) => kg >= 60), [true, false])
  // A machine that was used by 2,5 kg is not rounded to 5.
  assert.deepEqual(start(lifted(['Shoulder press', 1, 22.5, 8], ['Shoulder press', 2, 27.5, 6]), 'Shoulder press', { repsMin: 6, repsMax: 6 }), [27.5])
  assert.equal(bench.start({ ...target('Squat'), exercise: { ...ex('Squat'), id: 'Squat' } }), null)
})

test('an exercise left for long follows the form of the others, within limits', () => {
  const others = ['Panca piana', 'Lat machine', 'Leg curl', 'Curl ai cavi', 'Push down', 'Pulley']
  const grown = (by) => [1, 2, 3, 4].flatMap((period) => others.map((name) => [name, period, 40 * (1 + by * (period - 1)), 8]))
  const start = (forecast) => forecast.start({ ...target('Squat', { repsMin: 8, repsMax: 8 }), exercise: { ...ex('Squat'), id: 'Squat' } }).weights[0]
  assert.equal(start(lifted(['Squat', 1, 80, 8], ...grown(0))), 80)
  assert.ok(start(lifted(['Squat', 1, 80, 8], ...grown(0.03))) > 80)
  assert.ok(start(lifted(['Squat', 1, 80, 8], ...grown(-0.04))) < 80)
  assert.ok(start(lifted(['Squat', 1, 80, 8], ...grown(0.4))) <= 80 * 1.17) // never far above the last time
  // A weight noted wrong hardly counts.
  const odd = lifted(['Squat', 1, 80, 8], ['Squat', 2, 80, 8], ['Squat', 3, 160, 8], ['Squat', 4, 80, 8], ...grown(0))
  assert.ok(Math.abs(start(odd) - 80) <= 5, String(start(odd)))
})

test('after a pause the weights start again lighter, and come back in some weeks', () => {
  const day = (d) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10)
  /** What is proposed on a sheet begun after a pause of some days, over since `since`; before it 60 kg on the bench and 40 on the machine. */
  const after = (days, since, ...more) => {
    const rows = [['Panca piana', 1, 60, 8, { date: day(since + days) }], ['Lat machine', 1, 100, 8, { date: day(since + days) }], ...more]
    const list = rows.map(([name, period, weight, reps, about]) => ({ exercise: { ...ex(name), muscle: groupOf(ex(name).muscle), id: name }, period, perSide: false, label: name, plan: null, item: {}, sets: [{ weight, reps }], ...about }))
    return createForecast(list, null, [{ startedOn: day(since + days), endedOn: day(since) }])
  }
  const start = (forecast, name = 'Lat machine') => suggest({ target: { ...target(name, { repsMin: 8, repsMax: 8 }), exercise: { ...ex(name), id: name } }, followed: false, forecast })
  // Nothing for less than a month, a tenth after one, a fifth after three.
  assert.deepEqual([20, 40, 200].map((days) => start(after(days, 0)).weights[0]), [100, 90, 80])
  assert.deepEqual([start(after(20, 0)).reason, start(after(200, 0)).reason], ['', 'Ripresa graduale dopo la pausa.'])
  // Back in two months, or in half of the pause if it was shorter.
  assert.deepEqual([0, 14, 42, 56, 90].map((since) => Math.round(100 * (1 - Math.exp(-after(200, since).gone())))), [20, 15, 5, 0, 0])
  assert.deepEqual([0, 10, 20].map((since) => Math.round(100 * (1 - Math.exp(-after(40, since).gone())))), [10, 5, 0])
  assert.equal(start(after(200, 90)).reason, '')
  // What is lifted lighter in the first weeks does not make even lighter the ones still to do, left since a sheet before.
  const others = ['Pulley', 'Leg press', 'Chest press', 'Leg curl', 'Shoulder press', 'High row']
  const back = (period, weight, more) => others.map((name) => [name, period, weight, 8, more])
  const first = after(200, 7, ...back(1, 100, { date: day(300) }), ...back(2, 100, { date: day(207) }))
  const later = after(200, 7, ...back(1, 100, { date: day(300) }), ...back(2, 100, { date: day(207) }), ...back(3, 80, { date: day(5), own: true }))
  const [alone, together] = [first, later].map((f) => f.today('Lat machine').best)
  assert.ok(Math.abs(alone - together) < 0.02, `${alone} ${together}`)
  // The chart and the calculator say the same: today less than before, and nothing for who has never stopped.
  assert.ok(first.today('Lat machine').best < Math.log(100 * 1.266) - 0.15)
  assert.equal(lifted(['Panca piana', 1, 60, 8]).gone(), 0)
  // Weights written on the sheet before the pause, or after it.
  const written = (writtenAt) => suggest({ target: target('Lat machine', { weights: [100] }), forecast: after(200, 3), writtenAt })
  assert.deepEqual([written(day(210)), written(day(1))].map((s) => [s.weights[0], s.basis]), [[80, 'ripresa'], [100, 'scheda']])
})

test('sets and repetitions, and the weights there are', () => {
  assert.equal(share(1, 1), 1)
  assert.equal(share(10, 3), share(10, 4)) // the usual sets
  for (const sets of [1, 2, 3, 4, 5, 8]) for (let reps = 1; reps < 30; reps++) assert.ok(share(reps + 1, sets) <= share(reps, sets) && share(reps, sets + 1) <= share(reps, sets), `${sets} × ${reps}`)
  const bench = { bar: 20, step: () => 2.5 }
  assert.deepEqual([plates(61, bench), plates(61, { ...bench, perSide: true }), plates(8, { ...bench, perSide: true })], [60, 20, 2.5])
  assert.equal(plates(13.1, { bar: 0, step: () => 5 }), 10) // 15 would be 15% too much
})

test('an exercise left for long is judged from the ones done since then', () => {
  const chest = ['Panca piana manubri', 'Chest press', 'Croci manubri']
  const others = (name, by) => [1, 2, 3, 4].map((period) => [name, period, 40 * (1 + by * (period - 1)), 8])
  const forecast = lifted(['Panca piana', 1, 60, 8], ...chest.flatMap((n) => others(n, 0.05)), ...['Lat machine', 'Leg curl', 'Pulley'].flatMap((n) => others(n, 0)))
  const { best, last, others: count, points } = forecast.today('Panca piana')
  assert.deepEqual([last.sets[0].weight, count, points.length], [60, 3, 3])
  // It follows its own muscle more than the whole, never far from the last time, and ends where the calculator starts from.
  assert.ok(best > last.strength + 0.02 && best <= last.strength + 0.15 + 1e-9 && points.at(-1).strength === best, String(best - last.strength))
  assert.ok(points[0].strength < points[2].strength)
  const flat = lifted(['Pulley', 1, 60, 8], ...chest.flatMap((n) => others(n, 0.05)), ...['Lat machine', 'Leg curl', 'Pull down'].flatMap((n) => others(n, 0))).today('Pulley')
  assert.ok(flat.best - flat.last.strength < best - last.strength, 'the back did not go on as the chest')
  // On the last sheet, or just finished: what was lifted is what counts.
  assert.deepEqual(forecast.today('Chest press').points, [])
  assert.equal(forecast.today('Squat'), null)
  // Never done: from its movement, or from the whole group when nothing is like it.
  assert.ok(forecast.similar({ ...ex('Panca inclinata'), id: 'x' }).names.includes('Panca piana manubri'))
  assert.deepEqual(forecast.similar({ ...ex('Adductor machine'), id: 'x', muscle: 'gambe' }).names, [])
  assert.equal(forecast.similar({ ...ex('Adductor machine'), id: 'x', muscle: 'spalle' }), null)
})

test('who follows the suggestions does not go up one day and down the next', () => {
  for (const [name, first, reps, perSide = false] of [['Pectoral machine', 20, 8], ['Alzate laterali', 8, 10], ['Croci ai cavi', 7.5, 10], ['French press', 7.5, 8, true], ['Panca piana', 60, 8], ['Leg press', 100, 8]]) {
    const load = (w) => total(ex(name), w, perSide)
    let strength = load(first) * (1 + (reps + 1.5) / 30)
    let [weight, goal, failed, down] = [first, reps, 0, 0]
    for (let workout = 0; workout < 24; workout++) {
      // Every set a little weaker than the one before, and none longer than what is asked.
      const sets = [0, 1, 2, 3].map((n) => ({ weight, reps: Math.max(1, Math.min(goal, Math.floor(30 * (strength / load(weight) - 1) * (1 - 0.05 * n)))) }))
      if (sets.reduce((sum, s) => sum + s.reps, 0) / 4 < reps - 1) failed++
      const next = suggest({ target: target(name, { sets: 4, repsMin: reps, repsMax: reps, perSide }), session: { date: ago(3), perSide, sets }, now })
      if (next.weights[0] < weight) down++
      goal = Math.max(reps, Number(/servono (\d+)/.exec(next.reason)?.[1] ?? 0))
      weight = next.weights[0]
      strength *= 1.004
    }
    assert.ok(failed <= 3 && down <= 2 && weight >= first, `${name}: ${failed} non riusciti, ${down} volte in giù, alla fine ${weight}`)
  }
})

test('a different weight for every set', () => {
  const pyramid = target('Lat machine', { sets: 4, scheme: [8, 6, 4, 8] })
  const last = (reps) => ({ date: ago(5), sets: [50, 55, 60, 50].map((weight, n) => ({ weight, reps: reps[n] })) })
  assert.deepEqual(kg({ target: pyramid, session: last([8, 6, 5, 8]) }), [55, 60, 65, 55])
  assert.deepEqual(kg({ target: pyramid, session: last([8, 6, 4, 8]) }), [50, 55, 60, 50])
  assert.match(suggest({ target: pyramid, session: last([8, 6, 4, 8]), now }).reason, /Per 65 kg servono 5 ripetizioni nella serie più pesante/)
  assert.deepEqual(kg({ target: pyramid, session: last([8, 6, 3, 8]) }), [50, 55, 60, 50])
  assert.deepEqual(kg({ target: { ...pyramid, weights: [50, 55, 60, 50] } }), [50, 55, 60, 50])
  // Last time it was 3 x 12: heavier sets for fewer repetitions.
  const [eight, six, four, back] = kg({ target: pyramid, session: { date: ago(5), sets: [12, 12, 12].map((reps) => ({ weight: 50, reps })) } })
  assert.ok(eight < six && six <= four && back === eight, String([eight, six, four, back]))
  // From a pyramid back to 4 x 6-8: not the weight of the 4 repetitions.
  assert.deepEqual(kg({ target: target('Lat machine', { repsMin: 6, repsMax: 8 }), session: last([8, 6, 4, 8]) }), [50])
})

test('the weight on a plan counts until the first session after it', () => {
  const t = target('Panca piana', { weights: [70] })
  const session = did(60, [10, 10, 10])
  assert.deepEqual(kg({ target: t, session, writtenAt: ago(1).slice(0, 10) }), [70])
  assert.deepEqual(kg({ target: t, session, writtenAt: ago(9).slice(0, 10) }), [62.5])
})

test('weights per side are compared as totals', () => {
  // 20 kg per side on a 20 kg bar is a 60 kg bench press.
  const forecast = lifted(['Panca piana', 1, 65, 7])
  const whole = kg({ target: target('Panca inclinata'), forecast })[0]
  const side = kg({ target: target('Panca inclinata', { perSide: true }), forecast })[0]
  assert.ok(Math.abs(2 * side + 20 - whole) <= 7.5, `${whole} ${side}`)
  // An old sheet with the plates of one side, a new one with the total: 20 per side is 60.
  const old = { ...did(20, [10, 10, 10]), perSide: true }
  const now60 = suggest({ target: target('Panca piana'), session: old, now })
  assert.deepEqual(now60.weights, [62.5])
  assert.match(now60.reason, /^Ultima volta: 20 kg\/lato × 10, 10, 10/)
  assert.deepEqual(kg({ target: target('Panca piana', { perSide: true }), session: did(60, [10, 9, 8]) }), [20])
})

test('shorthand of the trainer', () => {
  assert.equal(shown({ sets: 4, scheme: [8, 6, 4, 8] }), '8-6-4-8')
  assert.equal(shown({ sets: 3, repsMin: 8, repsMax: 8, finish: { type: 'es', times: 2 } }), '3 × 8 + ES + ES')
  assert.equal(shown({ sets: 3, repsMin: 8, repsMax: 8, finish: { type: 'drop', reps: 8, pct: 30 } }), '3 × 8 + 8 sc. 30%')
  assert.equal(shown({ sets: 3, repsMin: 10, repsMax: 10, hold: 2 }), '3 × 10 isohold 2"')
  // The lighter weights the owner wrote in pencil: 30 then 20, 40 then 30, 12,5 then 10 and 7,5.
  const drop = { type: 'drop', reps: 8, pct: 30 }
  assert.deepEqual(lighter({ equipment: 'macchina', finish: drop }, 30), [20])
  assert.deepEqual(lighter({ equipment: 'macchina', finish: drop }, 40), [30])
  assert.deepEqual(lighter({ equipment: 'cavo', finish: drop }, 12.5), [10])
  assert.deepEqual(lighter({ equipment: 'cavo', finish: { type: 'scalare' } }, 12.5), [10, 7.5])
  assert.deepEqual(lighter({ equipment: 'macchina', finish: { type: 'scalare' } }, 30), [25, 20])
})

test('store: plan, workout, idempotent sets, edits keep history', () => {
  const store = createStore(openDb(':memory:'))
  const item = { name: 'Panca piana', sets: 3, repsMin: 8, repsMax: 10 }
  let plan = store.savePlan({ name: 'Uno', days: [{ name: 'A', items: [item] }] })
  let w = start(store, plan.days[0].id)
  const exerciseId = w.items[0].exerciseId
  for (const uid of ['a', 'b', 'b', 'c']) lift(store, w, { uid, exerciseId, weight: 60, reps: 10 })
  assert.equal(store.workout(w.uid).sets.length, 3)
  end(store, w)
  assert.equal(store.history()[0].volume, 1800)

  plan = store.savePlan({ name: 'Uno', days: [{ ...plan.days[0], items: [item, { name: 'Esercizio mio' }] }] }, plan.id)
  w = start(store, plan.days[0].id)
  assert.deepEqual(w.items[0].suggestion.weights, [62.5])
  assert.deepEqual(today(store, plan.days[0].id).items[0].suggestion.weights, [62.5])
  end(store, w) // empty: discarded
  assert.equal(store.history().length, 1)

  // The sheet with every kind of notation goes through the database unchanged, and the abs join a day.
  const rich = [
    { name: 'Lat machine', scheme: [8, 6, 4, 8], weights: [50, 55, 60, 50] },
    { name: 'Alzate laterali', sets: 3, repsMin: 10, linked: true, hold: 2 }, { name: 'Alzate frontali', sets: 3, repsMin: 10, linked: true },
    { name: 'Curl bilanciere EZ', sets: 3, repsMin: 8, perSide: true, finish: { type: 'drop', reps: 8, pct: 30 } },
  ]
  const sheet = store.savePlan({ name: 'Vera', days: [{ name: 'Giorno A', items: rich }, { name: 'Addome', items: [{ name: 'Plank', sets: 3, repsMin: 30, timed: true }] }] })
  const [first, held, last, curl] = sheet.days[0].items
  assert.deepEqual([held.hold, last.hold], [2, null])
  assert.deepEqual([first.sets, first.scheme, first.weights, last.linked, curl.perSide, curl.finish.pct], [4, [8, 6, 4, 8], [50, 55, 60, 50], true, true, 30])
  w = start(store, sheet.days[0].id)
  // Said twice, and with a day that is not on the sheet any more.
  for (const days of [[sheet.days[0].id, sheet.days[1].id], [sheet.days[0].id, sheet.days[1].id, 999]]) store.saveWorkout({ uid: w.uid, known: true, days })
  w = store.workout(w.uid)
  assert.deepEqual([w.name, w.items.length, w.items[4].name, w.items[1].hold], ['Giorno A + Addome', 5, 'Plank', 2])
  end(store, w)

  store.savePlan({ name: 'Corretta', days: [{ name: 'A', items: [{ label: 'Panca Scott', name: 'Curl panca Scott', read: 'Poses 800t', proposed: 'Panca piana' }, { label: 'Leg curl', name: 'Leg curl', read: 'LEG CURL', proposed: 'Leg curl' }] }] })
  // Only the reading that had to be corrected is remembered, with the name chosen for it.
  assert.deepEqual(store.vocabulary().filter((v) => v.text).map((v) => ({ ...v })), [{ text: 'Poses 800t', label: 'Panca Scott', name: 'Curl panca Scott' }])

  store.savePlan({ name: 'Due', days: [{ name: 'A', items: [{ name: 'Squat' }] }] })
  assert.equal(store.state().plan.name, 'Due')
  store.deletePlan(plan.id)
  assert.equal(store.exerciseHistory(exerciseId).sessions[0].max, 80)
  assert.throws(() => store.savePlan({ name: 'X', days: [] }), /almeno un esercizio/)
  assert.throws(() => store.savePlan({ name: 'X', days: [{ name: 'A', items: [{ name: 'Squat', hold: 90 }] }] }), /Squat, isohold/)

  // The sheet in use can be put away with nothing in its place, and taken back.
  const { id } = store.state().plan
  store.archive(id)
  assert.equal(store.state().plan, null)
  assert.ok(store.plan(id).endedOn)
  store.activate(id)
  assert.deepEqual([store.state().plan.id, store.plan(id).endedOn], [id, null])
})

test('a plan lasts two months, then goes to the history with its last weights', () => {
  const store = createStore(openDb(':memory:'))
  const item = (name, more) => ({ name, sets: 3, repsMin: 8, repsMax: 8, ...more })
  // The sheet of April is loaded as an old one, after the current one.
  const current = store.savePlan({ name: 'Settembre', startedOn: '2026-09-24', days: [{ name: 'Giorno A', items: [item('Chest press', { weights: [40] }), item('Low chest')] }] })
  const april = store.savePlan({ name: 'Aprile', startedOn: '2026-04-09', old: true, days: [{ name: 'Giorno A', items: [item('Low chest', { weights: [12.5] }), item('Leg press', { weights: [100] })] }] })
  let list = store.state().plans
  assert.deepEqual(list.map((p) => [p.name, p.active, p.startedOn, p.endedOn]), [['Settembre', 1, '2026-09-24', null], ['Aprile', 0, '2026-04-09', '2026-09-24']])
  assert.equal(store.state().plan.name, 'Settembre')
  assert.deepEqual(april.days[0].items[0].last.sets.map((s) => s.weight), [12.5])

  // Never done here, but in April: the old weight is the starting point.
  const [press, low] = today(store, current.days[0].id).items
  assert.deepEqual(press.suggestion.weights, [40])
  assert.deepEqual([low.last.plan, low.suggestion.weights, low.followed], ['Aprile', [12.5], false])
  // Where it comes from is not said: only what changes from one workout to the next.
  assert.equal(low.suggestion.reason, '')

  // Two workouts: the plan shows the weights of the last one.
  for (const [n, kg] of [40, 45].entries()) {
    const w = start(store, current.days[0].id)
    for (let i = 0; i < 3; i++) lift(store, w, { uid: `${n}-${i}`, exerciseId: press.exerciseId, weight: kg, reps: 8 })
    end(store, w)
  }
  assert.deepEqual(store.plan(current.id).days[0].items[0].last.sets.map((s) => s.weight), [45, 45, 45])
  const { weights, reason } = today(store, current.days[0].id).items[0].suggestion
  assert.deepEqual(weights, [45])
  assert.match(reason, /^Ultima volta: 45 kg × 8, 8, 8\. Completato\. Per 50 kg servono 10 ripetizioni/)

  // The new sheet takes over; September keeps its last weights whatever is lifted later.
  const next = store.savePlan({ name: 'Dicembre', startedOn: '2026-12-21', days: [{ name: 'Giorno A', items: [item('Chest press')] }] })
  list = store.state().plans
  assert.deepEqual(list.map((p) => [p.name, p.active, p.endedOn]), [['Dicembre', 1, null], ['Settembre', 0, '2026-12-21'], ['Aprile', 0, '2026-09-24']])
  const w = start(store, next.days[0].id)
  lift(store, w, { uid: 'later', exerciseId: press.exerciseId, weight: 60, reps: 8 })
  end(store, w)
  assert.deepEqual(store.plan(current.id).days[0].items[0].last.sets.map((s) => s.weight), [45, 45, 45])
  assert.equal(list[1].workouts, 2)

  // Editing the plan without touching the weights does not bring back the ones on the sheet.
  store.activate(current.id)
  const again = store.savePlan({ ...store.plan(current.id), name: 'Settembre bis' }, current.id)
  assert.deepEqual(again.days[0].items[0].last.sets.map((s) => s.weight), [45, 45, 45])
})

test('years of old sheets: chained end dates and one history per exercise', () => {
  const store = createStore(openDb(':memory:'))
  const sheet = (startedOn, kg, more = {}) => store.savePlan({
    name: startedOn, startedOn, ...more, days: [{ name: 'Giorno A', items: [{ name: 'Chest press', sets: 4, repsMin: 8, repsMax: 8, weights: [kg], perSide: more.perSide }] }],
  })
  // Loaded from the oldest: each one takes the place of the one before.
  sheet('2022-03-01', 20)
  sheet('2022-09-01', 25)
  sheet('2026-09-24', 40)
  const dates = () => store.state().plans.map((p) => [p.startedOn, p.endedOn, p.active])
  assert.deepEqual(dates(), [['2026-09-24', null, 1], ['2022-09-01', '2026-09-24', 0], ['2022-03-01', '2022-09-01', 0]])
  // One found later, in between: the ends move accordingly and the plan in use stays.
  sheet('2024-01-10', 15, { old: true, perSide: true })
  sheet('2022-05-01', 22.5, { old: true })
  assert.deepEqual(dates(), [['2026-09-24', null, 1], ['2024-01-10', '2026-09-24', 0], ['2022-09-01', '2024-01-10', 0], ['2022-05-01', '2022-09-01', 0], ['2022-03-01', '2022-05-01', 0]])

  const id = store.state().exercises.find((e) => e.name === 'Chest press').id
  assert.ok(store.state().trained.includes(id))
  const { perSide, sessions } = store.exerciseHistory(id)
  assert.equal(perSide, false)
  // 15 per side in 2024 is 30 in the notation of the current sheet.
  assert.deepEqual(sessions.map((s) => [s.date, s.plan, s.top]), [
    ['2022-05-01', '2022-03-01', 20], ['2022-09-01', '2022-05-01', 22.5], ['2024-01-10', '2022-09-01', 25], ['2026-09-24', '2024-01-10', 30],
    [new Date().toLocaleDateString('sv-SE'), '2026-09-24', 40],
  ])
  // An old sheet noted in another way does not change how the current one is read.
  const day = store.state().plan.days[0].id
  assert.equal(today(store, day).items[0].perSide, false)

  // Once followed in the app, the workouts replace the weights on paper.
  const w = start(store, day)
  lift(store, w, { uid: 'a', exerciseId: id, weight: 42.5, reps: 8 })
  end(store, w)
  assert.deepEqual(store.exerciseHistory(id).sessions.map((s) => [s.plan, s.top]).slice(-2), [['2024-01-10', 30], [null, 42.5]])
  // Every line knows the sheet it opens, the workouts done from one too.
  const lines = store.exerciseHistory(id).sessions
  assert.ok(lines.every((s) => store.plan(s.planId).days.some((d) => d.items.some((i) => i.exerciseId === id))))
  assert.deepEqual(lines.map((s) => Boolean(s.workout)).slice(-2), [false, true])
  const alone = start(store, null)
  lift(store, alone, { uid: 'alone', exerciseId: id, weight: 20, reps: 8 })
  end(store, alone)
  const last = store.exerciseHistory(id).sessions.at(-1)
  assert.deepEqual([last.planId, last.workout], [null, alone.uid])
})

test('the history goes on with an estimate, the calculator starts from it', () => {
  const store = createStore(openDb(':memory:'))
  const sheet = (startedOn, items) => store.savePlan({ name: startedOn, startedOn, days: [{ name: 'A', items: items.map(([name, kg, more]) => ({ name, sets: 4, repsMin: 8, repsMax: 8, weights: [].concat(kg), ...more })) }] })
  assert.deepEqual(store.strengths(), [])
  sheet('2025-01-10', [['Panca piana', [20, 25], { scheme: [8, 6], perSide: true }], ['Chest press', 40], ['Lat machine', 50], ['Dip', 5]])
  sheet('2025-09-10', [['Chest press', 45], ['Lat machine', 55]])
  sheet('2026-03-10', [['Chest press', 50], ['Lat machine', 60]])
  const id = (name) => store.state().exercises.find((e) => e.name === name).id
  const { perSide, sessions: [first], guess } = store.exerciseHistory(id('Panca piana'))
  // 25 by side for 6 is 70 with the bar: 84 once, 32 by side.
  assert.deepEqual([perSide, first.max, guess.others, guess.points.length], [true, 32, 1, 2])
  assert.equal(guess.points.at(-1).date, new Date().toLocaleDateString('sv-SE'))
  assert.ok(guess.points.at(-1).max > first.max && guess.points.at(-1).max < 45)
  // The same work as then, set by set.
  assert.deepEqual(guess.sets.map((s) => s.reps), [8, 6])
  assert.ok(guess.sets[0].weight >= 20 && guess.sets[1].weight > 25, JSON.stringify(guess.sets))
  for (const name of ['Chest press', 'Dip']) assert.equal(store.exerciseHistory(id(name)).guess, null)

  const list = new Map(store.strengths().map((s) => [s.id, s]))
  const [bench, press, incline] = ['Panca piana', 'Chest press', 'Panca inclinata'].map((n) => list.get(id(n)))
  assert.deepEqual([bench.perSide, bench.bar, bench.others, bench.last.text], [true, 20, 1, '20-25 kg/lato, 8 + 6'])
  assert.ok(Math.abs((bench.kg - 20) / 2 - guess.points.at(-1).max) < 0.06) // the end of the dashed line
  assert.deepEqual([press.others, press.last.plan, press.names], [null, '2026-03-10', null])
  assert.deepEqual([incline.last, incline.names.length], [null, 2])
  assert.equal(list.has(id('Dip')), false)
})

test('backups: two weeks of days, then a month at a time', () => {
  const days = Array.from({ length: 400 }, (_, n) => `palestra-${new Date(Date.UTC(2026, 11, 22) - n * 86_400_000).toISOString().slice(0, 10)}.db`)
  const gone = expired([...days, 'altro.db', 'palestra-2026-12-22.db.part'])
  const kept = days.filter((d) => !gone.includes(d))
  assert.deepEqual(kept.slice(0, 15), [...days.slice(0, 14), 'palestra-2026-12-01.db'])
  assert.deepEqual(kept.slice(15), ['11', '10', '09', '08', '07', '06', '05', '04', '03', '02', '01'].map((m) => `palestra-2026-${m}-01.db`))
  assert.ok(gone.every((d) => days.includes(d)))
})

test('a database of the first release keeps its data', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palestra-'))
  try {
    const old = new DatabaseSync(path.join(dir, 'palestra.db'))
    old.exec(fs.readFileSync(path.join(import.meta.dirname, 'first-release.sql'), 'utf8'))
    old.exec(`INSERT INTO exercises (id, name, muscle, equipment, per_side) VALUES (1, 'Hack squat', 'quadricipiti', 'macchina', 1);
      INSERT INTO plans (id, name, active, created_at, started_on) VALUES (1, 'Prima', 1, '2026-12-20', '2026-12-20');
      INSERT INTO plan_days (id, plan_id, pos, name) VALUES (1, 1, 0, 'Giorno A');
      INSERT INTO plan_items (day_id, pos, exercise_id, sets, weights, weights_at) VALUES (1, 0, 1, 4, '[15]', '2026-12-20');
      INSERT INTO workouts (id, name, started_at) VALUES (1, 'Giorno A', '2026-12-20T18:00:00Z');
      INSERT INTO sets (uid, workout_id, exercise_id, weight, reps, created_at) VALUES ('a', 1, 1, 15, 8, '2026-12-20T18:05:00Z');
      INSERT INTO photos VALUES (4, 1, 'salvata.jpg', 'image/jpeg', '2026-12-20'), (7, NULL, 'sola.jpg', 'image/jpeg', '2026-12-21');
      INSERT INTO body VALUES ('2026-12-21', 75);`)
    old.close()
    const db = openDb(dir)
    assert.deepEqual({ ...db.prepare('SELECT per_side, label FROM sets').get() }, { per_side: 1, label: 'Hack squat' })
    assert.equal(db.prepare('SELECT kg FROM body').get().kg, 75)
    assert.equal(db.prepare('SELECT count(*) AS n FROM pragma_table_info(?) WHERE name = ?').get('exercises', 'per_side').n, 0)
    const { state, adoptPhotos } = createStore(db)
    adoptPhotos()
    const [item] = state().plan.days[0].items
    assert.deepEqual([item.label, item.name, item.perSide, item.last.sets[0].weight], ['Hack squat', 'Hack squat', true, 15])
    // The photo never saved in a plan shows up as a draft.
    assert.deepEqual(db.prepare('SELECT draft_id FROM photos ORDER BY id').all().map((p) => p.draft_id), [null, 1])
    assert.deepEqual(state().drafts.map((d) => [d.id, d.photos, d.createdAt, d.ready]), [[1, [{ id: 7, cropped: false }], '2026-12-21', false]])
    db.close()
    openDb(dir).close() // a second start finds nothing left to do
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the trainer\'s names are shown, the standard exercise joins them', () => {
  const store = createStore(openDb(':memory:'))
  const item = (label, name, kg) => ({ label, name, sets: 3, repsMin: 8, repsMax: 8, weights: kg ? [kg] : [] })
  const plan = (name, startedOn, items) => store.savePlan({ name, startedOn, days: [{ name: 'Giorno A', items }] })
  plan('Vecchia', '2026-01-10', [item('Pull down', 'Lat machine', 60)])
  const now = plan('Attuale', '2026-09-24', [item('Lat machine fr.', 'Lat machine'), item('Pull down', 'Lat machine')])
  const [front, pull] = today(store, now.days[0].id).items
  assert.deepEqual([front.label, front.name, pull.label, pull.name], ['Lat machine fr.', 'Lat machine', 'Pull down', 'Lat machine'])
  // The other name of the same exercise is a starting point.
  assert.deepEqual([front, pull].map((i) => [i.last.plan, i.last.label, i.suggestion.weights]), [['Vecchia', 'Pull down', [60]], ['Vecchia', 'Pull down', [60]]])

  // Both in the same workout: two lines, each with its own weights.
  const w = start(store, now.days[0].id)
  assert.deepEqual(w.items.map((i) => i.label), ['Lat machine fr.', 'Pull down'])
  lift(store, w, { uid: 'a', exerciseId: front.exerciseId, label: front.label, weight: 50, reps: 8 })
  lift(store, w, { uid: 'b', exerciseId: pull.exerciseId, label: pull.label, weight: 65, reps: 8 })
  assert.deepEqual(store.workout(w.uid).sets.map((s) => [s.key === front.key, s.weight]), [[true, 50], [false, 65]])
  end(store, w)
  const again = today(store, now.days[0].id).items
  assert.deepEqual(again.map((i) => i.last.sets[0].weight), [50, 65])
  assert.deepEqual(store.plan(now.id).days[0].items.map((i) => i.last.sets[0].weight), [50, 65])

  // One history for the exercise, where every session keeps its name.
  assert.deepEqual(store.exerciseHistory(front.exerciseId).sessions.map((s) => [s.label, s.top]), [['Pull down', 60], ['Lat machine fr.', 50], ['Pull down', 65]])
  const found = store.state().exercises.find((e) => e.name === 'Lat machine')
  assert.deepEqual(found.labels.sort(), ['Lat machine fr.', 'Pull down'])
  assert.ok(found.aliases.includes('lat pulldown'))

  // A name keeps the meaning given to it on the sheets, also against the built-in one.
  plan('Nuova', '2026-12-01', [item('Pull down', 'Row machine')])
  assert.equal(rankExercises('PULL DOWN', store.vocabulary())[0].name, 'Row machine')
  assert.equal(rankExercises('PULL DOWN')[0].name, 'Pull down')

  // The same exercise twice in a day, for example heavy and then light.
  const twice = plan('Doppia', '2026-12-10', [item('Panca', 'Panca piana', 60), item('Panca', 'Panca piana', 40)])
  assert.deepEqual(today(store, twice.days[0].id).items.map((i) => [i.label, i.suggestion.weights]), [['Panca', [60]], ['Panca (2)', [40]]])
})

const line = (label, sets, at, more) => ({ text: `${label} ${sets}`, head: '', label, written: label, fit: 0, setsFit: 0, rule: false, date: null, tail: [], names: rankExercises(label).slice(0, 5).map((r) => ({ ...r, score: -60 * (1 - r.score) })), sets: [{ notation: sets, score: 0 }, { notation: '2x25', score: -20 }], box: [0.1, at, 0.5, 0.04], ends: [0.1, at, 0.6, at], view: [at, 1, 0.05, 0.5], ...more })
const title = (text, at, date = null) => ({ ...line(text, '1x8', at), fit: 5, setsFit: null, date })
const front = (date) => ({ lines: [title('COGNOME', 0.02), title('ROSSI', 0.05, date), line('PANCA PIANA', '4x8', 0.1), line('LAT MACHINE', '4x10', 0.15), line('CURL MANUBRI', '3x10', 0.2)] })
const back = { lines: [line('SQUAT', '5x5', 0.1, { head: 'B:', ends: [0.02, 0.1, 0.6, 0.1] }), line('LEG PRESS', '4x12', 0.15), line('CALF PRESSA', '4x20', 0.2)] }

test('no photo is ever out of sight: it is in a draft, in a plan, or gone', () => {
  const store = createStore(openDb(':memory:'))
  const listed = () => store.state().drafts.map((d) => [d.name, d.photos.map((p) => p.id), d.ready, d.items, d.checks])
  const [a, b] = ['fronte.jpg', 'retro.jpg'].map((f) => store.addPhoto(f, 'image/jpeg', { takenAt: '2026-04-20T10:00:00Z' }))
  assert.notEqual(a.draft, b.draft)
  assert.deepEqual(store.unreadPhotos(), [a.id, b.id])
  store.setPage(b.id, back)
  store.arrangeDrafts() // one is still to be read: nothing happens
  assert.deepEqual(listed(), [[null, [a.id], false, 0, 0], [null, [b.id], false, 0, 0]])
  store.setPage(a.id, front([9, 4, 2026]))
  store.arrangeDrafts()
  assert.deepEqual(listed(), [['09/04/2026', [a.id, b.id], true, 6, 0]])
  const id = store.state().drafts[0].id
  assert.deepEqual(store.openDraft(id).data.days.map((d) => [d.name, d.items.length]), [['Giorno A', 3], ['Giorno B', 3]])

  // The check goes on where it was left, whatever is uploaded meanwhile.
  const data = store.draft(id).data
  data.name = 'Scheda di aprile'
  data.days[0].items[0].weights = [60]
  store.saveDraft(id, data)
  const c = store.addPhoto('altra.jpg', 'image/jpeg')
  store.setPage(c.id, front([24, 9, null]))
  store.arrangeDrafts()
  assert.deepEqual(listed().map((d) => [d[0], d[1]]), [['24/09/2026', [c.id]], ['Scheda di aprile', [a.id, b.id]]])
  assert.throws(() => store.saveDraft(99, data), /non esiste/)
  for (const bad of [{ name: 'x' }, { days: [null], unread: [] }, { days: [{ items: [null] }], unread: [] }, null]) assert.throws(() => store.saveDraft(id, bad), /non valida/)

  // Photos read again: the rows get their new pictures, the corrections stay.
  const old = structuredClone(data)
  old.days[1].items[0].strip = { photo: b.id, box: [0.1, 0.11, 0.5, 0.04] }
  store.saveDraft(id, old)
  assert.deepEqual(store.openDraft(id).data.days[1].items[0].strip.view, [0.1, 1, 0.05, 0.5])
  assert.deepEqual(store.draft(id).data.days[0].items[0].weights, [60])

  // Saved as a plan, the draft is over and its photos are the plan's.
  const save = { ...data, draftId: id }
  const plan = store.savePlan(save)
  assert.deepEqual(plan.photos, [a.id, b.id])
  assert.deepEqual(plan.days[1].items[0].strip, { photo: b.id, box: [0.1, 0.1, 0.5, 0.04], view: [0.1, 1, 0.05, 0.5] })
  // The answer got lost and it is saved again: no second plan.
  assert.throws(() => store.savePlan(save), /già salvata/)
  assert.equal(store.state().plans.length, 1)

  // Deleted, it takes its photos with it.
  assert.deepEqual(store.deleteDraft(c.draft).map((p) => p.files), [['altra.jpg']])
  assert.deepEqual(listed(), [])
  // The sheet cut out of a photo goes with it, and gives way to a new one when it is read again.
  const cut = store.addPhoto('intera.jpg', 'image/jpeg')
  assert.deepEqual(store.setPage(cut.id, back, { cut: 'foglio-1.jpg', strips: 'righe-1.jpg' }), [])
  assert.deepEqual(store.setPage(cut.id, back, { strips: 'righe-2.jpg' }), ['foglio-1.jpg', 'righe-1.jpg'])
  assert.deepEqual(store.strayFiles(['intera.jpg', 'foglio-1.jpg', 'righe-2.jpg']), ['foglio-1.jpg'])
  assert.deepEqual(store.deleteDraft(cut.draft).map((p) => p.files), [['intera.jpg', 'righe-2.jpg']])
  // Typed instead of photographed.
  store.newDraft({ name: 'Scritta', days: [{ name: 'Giorno A', items: [{ label: 'Dip', name: 'Dip' }] }], unread: [] })
  assert.deepEqual(listed(), [['Scritta', [], true, 1, 0]])
  // Files the database does not know are found, to be shown and never deleted on their own.
  assert.deepEqual(store.strayFiles(['fronte.jpg', 'retro.jpg', 'persa.jpg']), ['persa.jpg'])
})

test('a photo in the wrong sheet is moved with its corrections, one added later brings its exercises', () => {
  const store = createStore(openDb(':memory:'))
  const upload = (file, page, more) => { const p = store.addPhoto(file, 'image/jpeg', more); store.setPage(p.id, page); return p }
  const read = (id) => store.draft(id).data.days.map((d) => [d.name, d.items.map((i) => [i.name, i.weights.join(' ')])])
  const one = upload('1.jpg', front([9, 4, 2026]))
  const two = upload('2.jpg', back)
  store.arrangeDrafts()
  const id = store.openDraft(one.draft).id
  const data = store.draft(id).data
  data.days[0].items[0].weights = [60]
  data.days[1].items[0].weights = [80]
  store.saveDraft(id, data)

  // The back becomes a draft of its own, with the weight typed on it, and the front keeps the rest.
  const alone = store.movePhoto(two.id, null).id
  const legs = [['Squat', '80'], ['Leg press', ''], ['Calf alla pressa', '']]
  assert.deepEqual(read(id), [['Giorno A', [['Panca piana', '60'], ['Lat machine', ''], ['Curl manubri', '']]]])
  assert.deepEqual(read(alone).map(([, items]) => items), [legs.map(([n]) => [n, n === 'Squat' ? '80' : ''])])
  // And back again: the empty draft is over.
  store.movePhoto(two.id, id)
  assert.deepEqual(read(id)[1], ['Giorno B', legs])
  assert.equal(store.state().drafts.length, 1)

  // A photo added to a sheet being checked: its exercises join the others; a second photo of the same page does not.
  const three = store.addPhoto('3.jpg', 'image/jpeg', { draftId: id })
  store.setPage(three.id, { lines: [line('FACE PULL', '3x15', 0.1, { head: 'C:', ends: [0.02, 0.1, 0.6, 0.1] }), line('ALZATE LATERALI', '3x12', 0.2)] })
  assert.deepEqual(read(id).at(-1), ['Giorno C', [['Face pull', ''], ['Alzate laterali', '']]])
  const again = store.addPhoto('4.jpg', 'image/jpeg', { draftId: id })
  store.setPage(again.id, back)
  assert.deepEqual(read(id).map(([, items]) => items.length), [3, 3, 2])
  assert.equal(store.draft(id).photos.length, 4)
})

test('the list of exercises is the owner\'s: names, muscles and what trainers call them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palestra-'))
  try {
    let db = openDb(dir)
    let store = createStore(db)
    const find = (name) => store.state().exercises.find((e) => e.name === name)
    const of = (line) => store.parse(line).days[0].items[0]
    assert.equal(of('Lat pulldown 4x8').name, 'Lat machine')

    // Another name for it, another meaning for a name of the trainers.
    const lat = find('Lat machine')
    store.updateExercise(lat.id, { name: 'Lat machine avanti', muscle: 'schiena', equipment: 'cavo', names: ['Tiraggio alto', 'tiraggio alto ', ''] })
    store.updateExercise(find('Row machine').id, { ...find('Row machine'), names: ['Remata'] })
    assert.deepEqual(find('Lat machine avanti').own, ['Tiraggio alto'])
    assert.ok(find('Lat machine avanti').aliases.includes('Lat machine'))
    assert.deepEqual(['Remata 4x8', 'Tiraggio alto 4x8', 'Lat machine 4x8'].map((l) => of(l).name), ['Row machine', 'Lat machine avanti', 'Lat machine avanti'])
    // A page or a draft that still has the old name saves on the same exercise.
    const plan = store.savePlan({ name: 'A', days: [{ name: 'A', items: [{ label: 'Lat', name: 'Lat machine' }, { label: 'Tiraggio', name: 'Tiraggio alto' }] }] })
    assert.deepEqual(plan.days[0].items.map((i) => i.exerciseId), [lat.id, lat.id])

    // One added, renamed while a draft uses it, then deleted.
    const own = store.createExercise({ name: 'Vogatore a corda', muscle: 'schiena', equipment: 'macchina', names: ['Rope pull'] })
    const draft = store.newDraft({ name: 'B', unread: [], days: [{ name: 'A', items: [{ label: 'Rope pull', name: 'Vogatore a corda' }] }] })
    store.updateExercise(own.id, { name: 'Rope climber', muscle: 'schiena', equipment: 'macchina', names: ['Rope pull'] })
    assert.equal(store.draft(draft.id).data.days[0].items[0].name, 'Rope climber')
    assert.throws(() => store.updateExercise(own.id, { name: 'Lat machine', muscle: 'schiena', equipment: 'macchina' }), /già il nome/)
    assert.throws(() => store.createExercise({ name: 'Nuovo', muscle: 'schiena', equipment: 'macchina', names: ['Panca piana'] }), /già il nome/)
    assert.throws(() => store.deleteExercise(lat.id), /elenco di base/)
    store.deleteExercise(own.id)
    assert.equal(find('Rope climber'), undefined)

    // A restart does not bring back what was changed.
    const count = store.state().exercises.length
    db.close()
    db = openDb(dir)
    store = createStore(db)
    assert.deepEqual([store.state().exercises.length, find('Lat machine'), find('Lat machine avanti').equipment], [count, undefined, 'cavo'])
    db.close()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('an exercise added by hand that later joins the list stays the same one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palestra-'))
  try {
    let db = openDb(dir)
    // As it was before the list had it.
    db.exec("DELETE FROM exercises WHERE base = 'Belt squat'")
    let store = createStore(db)
    const find = (name) => store.state().exercises.filter((e) => e.name.toLowerCase() === name)
    const own = store.createExercise({ name: 'Belt Squat', muscle: 'gambe', equipment: 'macchina', names: ['Squat cintura'] })
    const count = store.state().exercises.length
    store.savePlan({ name: 'A', startedOn: '2026-01-10', days: [{ name: 'A', items: [{ label: 'Belt sq', name: 'Belt Squat', sets: 3, repsMin: 6, repsMax: 6, weights: [30], perSide: true }] }] })
    assert.equal(own.custom, true)
    db.close()
    db = openDb(dir)
    store = createStore(db)
    const [now, twin] = find('belt squat')
    assert.deepEqual([now.id, now.name, now.custom, now.own, now.sheets, twin], [own.id, 'Belt Squat', false, ['Squat cintura'], ['Belt sq'], undefined])
    assert.equal(store.state().exercises.length, count)
    assert.deepEqual(store.exerciseHistory(own.id).sessions.map((s) => s.top), [30])
    db.close()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('muscles are chosen by group, and stay exact where it matters', () => {
  const store = createStore(openDb(':memory:'))
  const { exercises, muscles } = store.state()
  assert.deepEqual(muscles, ['addominali', 'petto', 'bicipiti', 'schiena', 'tricipiti', 'gambe', 'spalle'])
  assert.ok(exercises.every((e) => muscles.includes(e.muscle)))
  const find = (name) => store.state().exercises.find((e) => e.name === name)
  assert.deepEqual([find('Leg curl').muscle, find('Leg curl').exact], ['gambe', 'femorali'])
  // Moved to another group by the owner: the built-in detail is no longer true.
  store.updateExercise(find('Dip').id, { ...find('Dip'), muscle: 'tricipiti', names: [] })
  assert.equal(find('Dip').exact, 'tricipiti')
  // A new name without a muscle takes the one of the closest exercise.
  store.savePlan({ name: 'A', days: [{ name: 'A', items: [{ name: 'Leg extension monopodalica' }] }] })
  assert.equal(find('Leg extension monopodalica').muscle, 'gambe')
})

test('a name joined to the wrong exercise is moved, with its past', () => {
  const store = createStore(openDb(':memory:'))
  const find = (name) => store.state().exercises.find((e) => e.name === name)
  const item = (label, name, kg) => ({ label, name, sets: 3, repsMin: 8, repsMax: 8, weights: [kg] })
  store.savePlan({ name: 'A', startedOn: '2026-01-10', days: [{ name: 'A', items: [item('Pull down', 'Lat machine', 50), item('Lat mach', 'Lat machine', 60)] }] })
  const plan = store.savePlan({ name: 'B', startedOn: '2026-04-10', days: [{ name: 'A', items: [item('Pull down', 'Lat machine', 55)] }] })
  const w = start(store, plan.days[0].id)
  lift(store, w, { uid: 'a', exerciseId: find('Lat machine').id, label: 'Pull down', weight: 60, reps: 8 })
  end(store, w)
  assert.equal(store.moveLabel(find('Lat machine').id, { label: 'Pull down', to: find('Pull down').id }).moved, 2)
  assert.deepEqual(store.exerciseHistory(find('Pull down').id).sessions.map((s) => s.top), [50, 60])
  assert.deepEqual(store.exerciseHistory(find('Lat machine').id).sessions.map((s) => s.top), [60])
  assert.deepEqual(find('Lat machine').labels, ['Lat mach'])
})

test('"per lato" is understood when it was forgotten, and only then', () => {
  const store = createStore(openDb(':memory:'))
  const sheet = (startedOn, items) => store.savePlan({ name: startedOn, startedOn, days: [{ name: 'A', items: items.map(([name, kg, perSide]) => ({ name, sets: 4, repsMin: 6, repsMax: 6, weights: [kg], perSide })) }] })
  sheet('2025-01-10', [['Panca piana', 70], ['Hack squat', 30, true], ['Pulley', 40], ['Lat machine', 45]])
  const side = (name, kg, more) => store.tips({ startedOn: '2025-04-10', items: [{ name, weights: [kg], sets: 4, repsMin: 6, repsMax: 6, ...more }] })[0].perSide
  assert.deepEqual([side('Panca piana', 35), side('Panca piana', 25)], [true, true])
  assert.deepEqual([side('Panca piana', 60), side('Panca piana', 75), side('Pulley', 32.5), side('Lat machine', 55)], [false, false, false, false])
  assert.deepEqual([side('Hack squat', 32.5), side('Hack squat', 65)], [true, false])
  // Less than an empty bar; and nothing to compare with.
  assert.deepEqual([side('Squat', 15), side('Leg press', 40)], [true, false])
  // Chosen by hand, it stays; with no weight, like the last time.
  assert.deepEqual([side('Panca piana', 35, { perSide: false }), side('Panca piana', 70, { perSide: true })], [false, true])
  assert.deepEqual([side('Hack squat', null), side('Panca piana', null)], [true, false])
})

test('lighter weights noted on the sheet are kept apart from the sets', () => {
  const store = createStore(openDb(':memory:'))
  const down = { type: 'scalare', reps: [6, 6], weights: [25, 20] }
  const plan = store.savePlan({ name: 'A', startedOn: '2026-07-13', days: [{ name: 'A', items: [
    { name: 'Chest press', sets: 4, repsMin: 6, repsMax: 6, weights: [30], finish: down },
    { name: 'Lat machine', sets: 3, repsMin: 8, repsMax: 8, weights: [50, 55, 60] },
  ] }] })
  const [chest, lat] = plan.days[0].items
  assert.deepEqual(chest.finish, down)
  assert.deepEqual([lighter(chest, 30), lighter(chest, 60)], [[25, 20], [50, 40]])
  assert.deepEqual(lighter({ equipment: 'macchina', weights: [30], finish: { ...down, weights: [20] } }, 30), [20]) // no step above the noted one
  // The chart takes the first weight, not the lighter ones; equal sets can have a weight each.
  const find = (name) => store.state().exercises.find((e) => e.name === name).id
  assert.deepEqual(store.exerciseHistory(find('Chest press')).sessions[0].sets.map((s) => s.weight), [30])
  assert.deepEqual(store.exerciseHistory(find('Lat machine')).sessions[0].sets.map((s) => s.weight), [50, 55, 60])
  const w = start(store, plan.days[0].id)
  assert.deepEqual(w.items[1].suggestion.weights, [50, 55, 60])
  for (const [n, weight] of [50, 55, 60].entries()) lift(store, w, { uid: `l${n}`, exerciseId: find('Lat machine'), label: lat.label, weight, reps: 9 })
  end(store, w)
  assert.deepEqual(today(store, plan.days[0].id).items[1].suggestion.weights, [55, 60, 65])
})

test('moving an exercise keeps the ones done in turn together', () => {
  const days = [{ key: 'A', items: [{ key: 1, linked: true }, { key: 2, linked: false }, { key: 3, linked: false }] }, { key: 'B', items: [] }]
  const show = (list) => list.map((d) => d.items.map((i) => `${i.key}${i.linked ? '+' : ''}`).join(' '))
  assert.deepEqual(show(moveItem(days, 3, 'A', 0)), ['3 1+ 2', ''])
  assert.deepEqual(show(moveItem(days, 1, 'A', 1)), ['2+ 1 3', ''])
  assert.deepEqual(show(moveItem(days, 3, 'A', 1)), ['1+ 3+ 2', ''])
  assert.deepEqual(show(moveItem(days, 1, 'B', 0)), ['2 3', '1'])
  assert.deepEqual(show(moveItem(days, 2, 'A', 1)), show(days))
})

test('the weights of a new sheet come before the ones of the sheet it replaces', () => {
  const store = createStore(openDb(':memory:'))
  const save = (name, kg, startedOn) => store.savePlan({ name, startedOn, days: [{ name: 'A', items: [{ name: 'Chest press', sets: 4, repsMin: 6, repsMax: 6, weights: [kg] }] }] })
  save('Vecchia', 20, '2026-01-10')
  const plan = save('Nuova', 30)
  assert.deepEqual(today(store, plan.days[0].id).items[0].suggestion.weights, [30])
})

test('the editor suggests the weights that the workouts will propose', () => {
  const store = createStore(openDb(':memory:'))
  const at = (startedOn, items) => store.savePlan({ name: startedOn, startedOn, days: [{ name: 'A', items }] })
  at('2026-02-02', [{ name: 'Lat machine', sets: 5, repsMin: 5, repsMax: 5, weights: [60] }, { name: 'Horizontal bench press', sets: 5, repsMin: 5, repsMax: 5, weights: [35], perSide: true }, { name: 'Curl a martello', sets: 3, repsMin: 8, repsMax: 8, weights: [15] }])
  at('2026-04-09', [{ name: 'Lat machine', sets: 4, repsMin: 8, repsMax: 8, weights: [55] }, { name: 'Dip', sets: 3, repsMin: 8, repsMax: 8 }])
  const items = [
    { name: 'Lat machine', scheme: [8, 6, 4, 8] }, { name: 'Horizontal bench press', sets: 4, repsMin: 6, repsMax: 8 }, { name: 'Curl a martello', sets: 3, finish: { type: 'isomix' }, linked: true },
    { name: 'Curl manubri', sets: 3, repsMin: 10, repsMax: 10, hold: 2 }, { name: 'Dip', sets: 3, repsMin: 8, repsMax: 8 }, { name: 'Panca piana', sets: 4, repsMin: 8, repsMax: 8, weights: [60] },
  ]
  const tips = store.tips({ inUse: true, startedOn: '2026-07-13', items: items.map((i, n) => ({ ...i, turn: Boolean(i.linked || items[n - 1]?.linked) })) })
  assert.equal(tips[1].perSide, true) // as the last time
  const plan = at('2026-07-13', items.map((i, n) => ({ ...i, perSide: tips[n].perSide })))
  const day = today(store, plan.days[0].id).items
  assert.deepEqual(day.slice(0, 5).map((i) => i.suggestion.weights), tips.slice(0, 5).map((t) => t.weights))
  assert.deepEqual(day[5].suggestion.weights, [60]) // written on the sheet
  const [eight, six, four, back] = tips[0].weights
  assert.ok(eight === back && eight < six && six < four && four <= 65, String(tips[0].weights))
  assert.deepEqual([tips[0].reason, tips[3].reason], ['', 'Prima volta: stima prudente.'])
  assert.deepEqual(tips[4].weights, [0])
  // They are on the page of the sheet too, but not in the history: nobody lifted them.
  assert.deepEqual(store.plan(plan.id, true).days[0].items[0].tip, tips[0].weights)
  const id = (name) => store.state().exercises.find((e) => e.name === name).id
  assert.equal(store.exerciseHistory(id('Lat machine')).sessions.length, 2)
  // From the first workout on, one session after the other.
  const w = start(store, plan.days[0].id)
  for (const [n, reps] of [8, 6, 5, 8].entries()) lift(store, w, { uid: `u${n}`, exerciseId: id('Lat machine'), label: 'Lat machine', weight: [50, 55, 60, 50][n], reps })
  end(store, w)
  const [again] = today(store, plan.days[0].id).items
  assert.deepEqual([again.suggestion.weights, again.followed], [[55, 60, 65, 55], true])
  assert.match(again.suggestion.reason, /^Ultima volta: 50 × 8, 55 × 6, 60 × 5, 50 × 8\. Completato/)
  assert.deepEqual(store.tips({ inUse: true, items: [{ name: 'Mai visto', sets: 3 }] }), [null])
})

test('a day left for later: saved with its doubts, defined once it was done', () => {
  const store = createStore(openDb(':memory:'))
  const [bench, curl] = ['Panca piana', 'Leg curl'].map((name) => ({ label: name, name, sets: 3, repsMin: 8, repsMax: 8 }))
  // As the reader leaves them: a name that is not in the list, and sets it is not sure of.
  const odd = { label: 'Inato', name: 'Inato', sets: 3, repsMin: 10, repsMax: 10, read: 'INATO', proposed: 'Lat machine', unknown: true, check: true, checkSets: false, guesses: [{ label: 'Inato', name: 'Lat machine' }], setsGuesses: [] }
  const squat = { label: 'Squat', name: 'Squat', scheme: [6, 8], read: 'SQUAT', proposed: 'Squat', check: true, checkSets: true, guesses: [], setsGuesses: ['6-8 rip.'] }
  let plan = store.savePlan({ name: 'Nuova', days: [{ name: 'A', items: [{ ...bench, weights: [60] }, { ...curl, check: true }] }, { name: 'C', todo: true, items: [odd, squat, { ...bench, name: 'Plank', label: 'Plank', timed: true }] }] })
  const day = () => plan.days[1]
  assert.deepEqual(plan.days.map((d) => d.todo), [false, true])
  assert.equal(store.state().plans[0].todo, 1)
  assert.deepEqual(plan.days[0].items.map((i) => i.doubt), [null, null]) // saved: taken as they are
  assert.deepEqual(day().items.map((i) => i.doubt && [i.doubt.unknown, i.doubt.checkSets, i.doubt.guesses.length, i.doubt.setsGuesses]), [[true, false, 1, []], [false, true, 0, ['6-8 rip.']], null])
  // Nothing is learnt from a name still to be settled.
  assert.deepEqual(store.vocabulary().filter((v) => v.text), [])

  // Done in part: still to be defined. Then in full.
  const done = (labels) => {
    const w = start(store, day().id)
    for (const i of w.items.filter((i) => labels.includes(i.label))) lift(store, w, { uid: `${w.uid} ${i.label}`, exerciseId: i.exerciseId, label: i.label, weight: 40, reps: 8 })
    end(store, w)
    plan = store.plan(plan.id)
  }
  done(['Inato'])
  assert.equal(day().todo, true)

  // The name is settled: what was lifted follows it, the exercise made for it goes away, the reading is remembered.
  const edited = (change) => ({ name: 'Nuova', days: plan.days.map((d) => ({ ...d, items: d.items.map(({ doubt, ...i }) => change({ ...i, ...doubt })) })) })
  plan = store.savePlan(edited((i) => (i.label === 'Inato' ? { ...i, label: 'Row', name: 'Row machine', unknown: false, check: false } : i)), plan.id)
  assert.deepEqual([day().todo, day().items[0].doubt, day().items[0].last.sets[0].weight, day().items[1].doubt.checkSets], [true, null, 40, true])
  assert.ok(!store.state().exercises.some((e) => e.name === 'Inato'))
  assert.deepEqual(store.vocabulary().filter((v) => v.text).map((v) => [v.text, v.name]), [['INATO', 'Row machine']])
  done(['Squat'])
  assert.equal(day().todo, false)

  // By hand, whatever is there; it goes away when the sheet is saved with all its weights.
  store.markDay(day().id, { todo: true })
  plan = store.plan(plan.id)
  assert.equal(day().todo, true)
  plan = store.savePlan(edited((i) => i), plan.id)
  assert.equal(day().todo, true) // nothing was written on it
  plan = store.savePlan(edited((i) => (i.label === 'Squat' ? { ...i, weights: [50, 45] } : i)), plan.id)
  assert.equal(day().todo, false)
  plan = store.savePlan({ ...edited((i) => i), days: edited((i) => i).days.map((d) => ({ ...d, todo: true })) }, plan.id)
  assert.deepEqual(plan.days.map((d) => d.todo), [true, true])
  // A day still without exercises can wait too.
  assert.deepEqual(store.savePlan({ name: 'Vuota', days: [{ name: 'A', items: [bench] }, { name: 'B', todo: true, items: [] }] }).days.map((d) => [d.name, d.todo, d.items.length]), [['A', false, 1], ['B', true, 0]])
  assert.throws(() => store.markDay(999, { todo: true }), /Giorno/)

  // On a draft only the other days are to be checked.
  store.newDraft({ name: 'Bozza', startedOn: '2026-12-01', days: [{ name: 'A', items: [squat] }, { name: 'C', todo: true, items: [odd, squat] }], unread: [] })
  assert.deepEqual(store.state().drafts.map((d) => [d.items, d.checks]), [[3, 1]])
})

test('a pause says when a sheet was really left', () => {
  const store = createStore(openDb(':memory:'))
  const sheet = (startedOn, kg, more) => store.savePlan({ name: startedOn, startedOn, ...more, days: [{ name: 'A', items: [{ name: 'Chest press', sets: 4, repsMin: 8, repsMax: 8, weights: [kg] }] }] })
  const [, long, last] = [['2024-05-21', 30], ['2024-07-22', 40], ['2025-11-04', 35]].map(([on, kg]) => sheet(on, kg))
  const ends = () => store.state().plans.map((p) => p.endedOn)
  assert.deepEqual(ends(), [null, '2025-11-04', '2024-07-22'])
  const pause = (startedOn, endedOn, id) => store.savePause({ startedOn, endedOn }, id)
  pause('2024-10-01', '2025-10-28') // a week before the next sheet: nobody went back to the old one
  assert.deepEqual(ends(), [null, '2024-10-01', '2024-07-22'])
  const [{ id }] = store.state().pauses
  const chest = store.state().exercises.find((e) => e.name === 'Chest press').id
  // Its weights are from then: on its page, on the chart, for the suggestions.
  assert.equal(store.plan(long.id).days[0].items[0].last.date, '2024-10-01')
  assert.deepEqual(store.exerciseHistory(chest).sessions.map((s) => s.date).slice(0, 2), ['2024-07-22', '2024-10-01'])
  // In the middle of a sheet: it went on until the next one.
  pause('2024-08-05', '2024-09-01', id)
  assert.deepEqual([ends()[1], ...store.state().pauses.map((p) => ({ ...p }))], ['2025-11-04', { id, startedOn: '2024-08-05', endedOn: '2024-09-01' }])
  // How much of a sheet it takes: what falls within its days.
  assert.deepEqual([['2024-07-22', '2025-11-04'], ['2024-08-20', '2024-10-01'], ['2024-09-01', '2024-10-01'], ['2024-05-21', '2024-08-05']].map(([from, to]) => pausedIn(store.state().pauses, from, to)), ['4 settimane', '12 giorni', null, null])
  store.deletePause(id)
  assert.deepEqual([ends()[1], store.state().pauses], ['2025-11-04', []])

  for (const [from, to, why] of [
    ['', '2024-09-01', /Inizio: campo obbligatorio/], ['2024-02-31x', '2024-09-01', /Inizio/], ['2024-09-01', '2024-09-01', /dopo l’inizio/], ['2024-09-01', '2999-01-01', /futuro/],
    ['2024-05-21', '2024-07-22', /“2024-05-21” è tutta nel periodo/],
  ]) assert.throws(() => pause(from, to), why)
  assert.throws(() => pause('2024-08-05', '2024-09-01', 99), { status: 404 })
  pause('2024-10-01', '2025-11-04')
  pause('2024-10-01', '2025-11-04') // said twice
  assert.equal(store.state().pauses.length, 1)
  assert.throws(() => pause('2025-11-01', '2025-11-20'), /Si sovrappone alla pausa dal 01\/10\/2024 al 04\/11\/2025/)

  // There are workouts that say it: not a pause, or a sheet that was used again after it.
  const train = (planDay, at) => {
    const uid = crypto.randomUUID()
    store.saveWorkout({ uid, days: [planDay], startedAt: `${at}T17:00:00.000Z`, sets: [{ uid: `${uid}s`, exerciseId: chest, label: 'Chest press', weight: 40, reps: 8, at: `${at}T17:30:00.000Z` }], finished: true })
  }
  train(last.days[0].id, '2026-02-10')
  assert.throws(() => pause('2026-02-01', '2026-03-01'), /c’è un allenamento, il 10\/02\/2026/)
  train(last.days[0].id, '2026-02-12')
  assert.throws(() => pause('2026-02-01', '2026-03-01'), /ci sono 2 allenamenti, il primo il 10\/02\/2026/)
  pause('2026-02-12', '2026-05-01') // the last day before it, and the first after, can be of training
  sheet('2026-05-10', 45)
  assert.equal(ends()[1], '2026-02-12')
  train(last.days[0].id, '2026-05-01')
  assert.equal(ends()[1], '2026-05-10')
})

test('an exercise is looked up in all the sheets, by any of its names', () => {
  const store = createStore(openDb(':memory:'))
  const save = (startedOn, days) => store.savePlan({ name: startedOn, startedOn, days: days.map((items, n) => ({ name: `Giorno ${'AB'[n]}`, items })) })
  const lat = (label, kg) => ({ label, name: 'Lat machine', sets: 4, repsMin: 8, repsMax: 8, weights: [kg] })
  save('2026-01-10', [[lat('Lat mach fr', 50), { label: 'P incl man', name: 'Panca inclinata manubri', sets: 3, repsMin: 8, repsMax: 8, weights: [16] }]])
  const latest = save('2026-04-10', [[{ name: 'Squat', sets: 4, repsMin: 6, repsMax: 6, weights: [70] }], [lat('Tiraggio alto', 55), { label: 'Bic conc', name: 'Curl concentrato', sets: 3, repsMin: 10, repsMax: 10 }, { label: 'P incl', name: 'Panca inclinata manubri', sets: 3, repsMin: 8, repsMax: 8 }]])
  const { exercises } = store.state()
  const find = (query) => lookUp(store.sheets(), exercises, query).map((s) => s.items.map((i) => i.label))
  assert.deepEqual(find('lat machine'), [['Tiraggio alto'], ['Lat mach fr']]) // the one in use first
  assert.deepEqual(find('Lat pulldown'), [['Tiraggio alto'], ['Lat mach fr']]) // another name of the same exercise
  assert.deepEqual(find('tiraggio'), [['Tiraggio alto']]) // the trainer's words, on that sheet only
  assert.deepEqual(find('panca incl'), [['P incl'], ['P incl man']])
  assert.deepEqual(find('spinte manubri'), [['P incl'], ['P incl man']]) // part of a synonym, as nothing is called so
  assert.deepEqual(find('BICIPITI'), [['Bic conc']])
  assert.deepEqual(find('schiena'), [['Tiraggio alto'], ['Lat mach fr']])
  assert.deepEqual(find('pressa'), [])
  // With the day it is on, the weights used and, where there is none yet, the ones to start with.
  const [now, old] = store.sheets()
  assert.deepEqual([now.id, now.items[1].day, now.items[1].last.sets[0].weight], [latest.id, 'Giorno B', 55])
  assert.equal(old.items[0].last.sets[0].weight, 50)
  assert.deepEqual([now.items[3].tip, now.items[1].tip, old.items[0].tip], [[16], null, null])
})

test('without a sheet the weight follows the repetitions done', () => {
  const store = createStore(openDb(':memory:'))
  const id = store.state().exercises.find((e) => e.name === 'Panca piana').id
  const workout = (weight, reps) => {
    const w = start(store, null)
    for (const n of [1, 2, 3]) lift(store, w, { uid: crypto.randomUUID(), exerciseId: id, weight, reps })
    end(store, w)
    return store.suggestFor(id, {}).suggestion.weights
  }
  // From 8 to 12, then more weight: the same repetitions as the last time are not a reason to go up.
  assert.deepEqual([workout(60, 8), workout(60, 10), workout(60, 12)], [[60], [60], [62.5]])
  assert.deepEqual([workout(80, 5), workout(80, 6)], [[80], [82.5]])
})
