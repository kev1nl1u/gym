// How good the suggested weights are: every sheet is guessed from the ones before it and compared with the weights
// really used on it. It works on a copy of the database; it needs real sheets, so it is not a test.
//   node tools/replay.mjs ~/.local/share/palestra
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openDb } from '../server/disk.js'
import { createStore } from '../server/store.js'
import { total } from '../server/suggest.js'
import { stepFor } from '../public/js/shared.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palestra-replay-'))
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }))
new DatabaseSync(path.join(process.argv[2], 'palestra.db'), { readOnly: true }).exec(`VACUUM INTO '${dir}/palestra.db'`)
const db = openDb(dir)
const store = createStore(db)
const { exercises, plans } = store.state()
const equipment = new Map(exercises.map((e) => [e.id, e.equipment]))

const results = []
// From the last sheet backwards: once taken away, the database is as it was the day it was loaded.
for (const { id, startedOn } of plans.sort((a, b) => (a.startedOn < b.startedOn ? 1 : -1))) {
  const items = store.plan(id).days.flatMap((d) => d.items)
  store.deletePlan(id)
  db.prepare('DELETE FROM workouts WHERE started_at >= ?').run(startedOn)
  const before = new Set(store.state().trained)
  store.tips({ inUse: true, startedOn, items: items.map((i) => ({ ...i, weights: [] })) }).forEach((tip, n) => {
    const item = items[n]
    const used = item.last?.sets.map((s) => s.weight) ?? []
    const exercise = { name: item.name, equipment: equipment.get(item.exerciseId) }
    if (item.timed || exercise.equipment === 'corpo' || !used.some((kg) => kg > 0) || !tip?.weights.some((kg) => kg > 0)) return
    const pairs = tip.weights.map((kg, k) => [kg, used[Math.min(k, used.length - 1)]])
    results.push({
      known: before.has(item.exerciseId),
      off: pairs.reduce((sum, [a, b]) => sum + Math.log(total(exercise, a, item.perSide) / total(exercise, b, item.perSide)), 0) / pairs.length,
      near: pairs.every(([a, b]) => Math.abs(a - b) <= stepFor(exercise.equipment, b)),
    })
  })
}

const share = (list, test) => `${Math.round((100 * list.filter(test).length) / list.length)}%`
for (const [name, list] of [['Esercizi già fatti', results.filter((r) => r.known)], ['Esercizi mai fatti', results.filter((r) => !r.known)]]) {
  if (!list.length) continue
  const typical = list.map((r) => Math.abs(r.off)).sort((a, b) => a - b)[list.length >> 1]
  console.log(`${name}: ${list.length}. Scarto tipico ${Math.round(100 * typical)}%, entro uno scatto ${share(list, (r) => r.near)}, oltre il 20% in più ${share(list, (r) => r.off > 0.2)}, oltre il 20% in meno ${share(list, (r) => r.off < -0.2)}.`)
}
