import { exactMuscle } from './catalog.js'
import { EXERCISE } from './plan.js'

// How sheets are made: which muscle comes after which, and which exercises come up often. Counted
// on nine real sheets of three trainers; the sheets saved in the app are added to them. It only
// tips the scale between readings that are nearly as good (server/compose.js).

const NEXT = {
  start: { petto: 6, addome: 3 },
  addome: { addome: 22, petto: 3 },
  petto: { petto: 27, bicipiti: 7, quadricipiti: 2, schiena: 1, tricipiti: 1, spalle: 1 },
  schiena: { schiena: 27, tricipiti: 7, bicipiti: 1, spalle: 1 },
  bicipiti: { bicipiti: 19, schiena: 8, spalle: 1 },
  tricipiti: { tricipiti: 16, quadricipiti: 7, petto: 3 },
  quadricipiti: { quadricipiti: 17, femorali: 8, glutei: 1 },
  femorali: { polpacci: 8, femorali: 1, glutei: 1 },
  glutei: { femorali: 1, polpacci: 1 },
  polpacci: { spalle: 7, polpacci: 2, addome: 1 },
  spalle: { spalle: 25, addome: 4, tricipiti: 2, bicipiti: 1 },
}
const OFTEN = ['Sollevamento gambe', 'Lat machine', 'Push down', 'Leg extension', 'Calf alla pressa', 'Alzate laterali', 'Panca presa stretta', 'Curl bilanciere EZ', 'Lento avanti manubri',
  'Leg press', 'Panca inclinata multipower', 'Estensione tricipiti un manubrio', 'Dip', 'Crunch', 'Panca piana', 'Chest press', 'Pulley', 'Curl manubri', 'Curl concentrato', 'Face pull', 'Horizontal bench press',
  'Curl ai cavi', 'Pendulum squat', 'Row machine']

/** sheets: the saved ones, [[{ name, muscle }, ...], ...]. Returns { muscle(name), next(a, b), often(name) }, the last two as logarithms. */
export function learnHabits(sheets = []) {
  const next = Object.fromEntries(Object.entries(NEXT).map(([from, to]) => [from, { ...to }]))
  const times = new Map(OFTEN.map((name) => [name, 2]))
  sheets = sheets.map((items) => items.map((e) => ({ name: e.name, muscle: exactMuscle(e) })))
  const muscles = new Map(sheets.flat().map((e) => [e.name, e.muscle]))
  for (const items of sheets) {
    let last = 'start'
    for (const { name, muscle } of items) {
      next[last] ??= {}
      next[last][muscle] = (next[last][muscle] ?? 0) + 1
      times.set(name, (times.get(name) ?? 0) + 2)
      last = muscle
    }
  }
  const kinds = new Set([...EXERCISE.values()].map((e) => e.muscle)).size
  const total = Object.fromEntries(Object.entries(next).map(([from, to]) => [from, Object.values(to).reduce((a, b) => a + b, 0)]))
  return {
    muscle: (name) => muscles.get(name) ?? EXERCISE.get(name)?.muscle,
    next: (from, to) => Math.log(((next[from]?.[to] ?? 0) + 0.25) / ((total[from] ?? 0) + 0.25 * kinds)),
    often: (name) => Math.log(((times.get(name) ?? 0) + 1) / 5),
  }
}
