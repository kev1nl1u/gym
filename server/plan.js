import { CATALOG } from './catalog.js'
import { readSets } from '../public/js/notation.js'
import { drops } from '../public/js/shared.js'

// What typed text (parse.js) and photos (compose.js) share when they become a plan.

export const EXERCISE = new Map(CATALOG.map((e) => [e.name, e]))
const abs = (item) => EXERCISE.get(item.name)?.muscle === 'addome'

/** One starting weight per set (or a single one for all), out of the numbers noted for an exercise. */
export function startingWeights({ scheme, finish }, list) {
  if (!list.length) return []
  if (scheme) {
    const known = list.slice(-scheme.length)
    // Above and beside the line they come in any order: fewer repetitions, more weight.
    if (known.length === scheme.length) return scheme.every((r, n) => !n || r <= scheme[n - 1]) ? [...known].sort((a, b) => a - b) : known
    // "8-8-6-6" with 35 and 40, "6-6-6-21" with 27,5 and 12,5: one weight for each number of repetitions.
    const kinds = [...new Set(scheme)]
    if (known.length === kinds.length) return scheme.map((reps) => known[kinds.indexOf(reps)])
    // Fewer weights than that: a set takes the one of the same repetitions, or the last known.
    return scheme.map((reps, n) => known[n] ?? known[scheme.slice(0, known.length).indexOf(reps)] ?? known.at(-1))
  }
  if (finish?.type === 'drop') return [Math.max(...list.slice(-2))]
  if (finish?.type === 'scalare') return [Math.max(...list.slice(-3))]
  return [list.at(-1)]
}

/** The lighter weights noted after the main one, for sets that go on with less: "30 25 20" is 30 and then these. */
export function lighterWeights(item, list) {
  const count = drops(item)
  return count ? [...new Set(list.slice(-1 - count))].sort((a, b) => b - a).slice(1) : []
}

/** The fields of a plan item for a notation such as "3x8+8 sc. 30%". */
export function fromNotation(notation) {
  const found = notation && readSets(notation)
  if (!found) return { sets: null, repsMin: null, repsMax: null, scheme: null, timed: false, finish: null, hold: null }
  const { before, after, ...fields } = found
  return fields
}

/**
 * Exercises joined by a brace "x3 alt": the number of sets is beside one line only, the others have
 * just their repetitions (`lone`). Two exercises, sometimes three. Removes `lone`, `pair` and `round`.
 */
export function pairUp(items) {
  const half = (i) => i && i.lone && !i.linked
  const join = (from, to, sets) => {
    for (let n = from; n <= to; n++) {
      Object.assign(items[n], { sets, scheme: null, linked: n < to })
      items[n].weights = items[n].weights.slice(-1)
    }
  }
  items.forEach((item, n) => {
    if (!item.round) return
    let [from, to] = [n, n]
    while (half(items[from - 1]) && to - from < 2) from--
    while (half(items[to + 1]) && to - from < 2) to++
    if (from < to) join(from, to, item.sets)
  })
  // The "x3" was not found: two or three lines in a row with repetitions only.
  items.forEach((item, n) => {
    if (!half(item) || items[n - 1]?.linked) return
    let to = n
    while (half(items[to + 1]) && to - n < 2) to++
    if (items.slice(n, to + 1).every((i) => i.pair)) {
      // "12-20": a set of 12 and one of 20, unless the user says it is a range.
      Object.assign(item, { sets: 2, scheme: item.pair, check: true, checkSets: true, lone: false })
      return
    }
    if (to === n) return
    join(n, to, null)
    for (let k = n; k <= to; k++) Object.assign(items[k], { check: true, checkSets: true })
  })
  for (const item of items) for (const key of ['lone', 'pair', 'round']) delete item[key]
}

/** Exercises before the first letter are a block of their own, nearly always the abs; or the "A:" was not read. */
export function nameUntitled(days) {
  for (const d of days) {
    if (d.untitled && days.length > 1) {
      const first = !days.some((x) => x !== d && x.name === 'Giorno A')
      d.name = d.items.filter(abs).length >= d.items.length / 2 ? 'Addome' : first ? 'Giorno A' : 'Extra'
    }
    delete d.untitled
  }
  return days.filter((d) => d.items.length)
}

/** Date alone on a line, as { day, month, year? }. */
export function readDate(line) {
  const m = /^\D{0,2}(\d{1,2})\s*[/.·-]?\s*(\d{1,2})(?:\s*[/.·-]\s*(\d{2}|\d{4}))?\D{0,2}$/.exec(line.trim())
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 31 || Number(m[2]) < 1 || Number(m[2]) > 12) return null
  return { day: Number(m[1]), month: Number(m[2]), year: m[3] ? 2000 + (Number(m[3]) % 100) : null }
}
