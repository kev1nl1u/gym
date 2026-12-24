import { WAYS, nice } from './names.js'
import { EXERCISE } from './plan.js'

// What the reader of the photos (ocr/) looks for on a line: the names of the exercises and the ways
// of writing sets and repetitions. A `shape` has only letters, digits and signs, without spaces;
// `cost` is how unusual it is: 0 for the most common, about 1 for each step away from it.

const bare = (s) => s.normalize('NFD').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** [{ shape, label, name, cost }]. own: [{ label, name, text? }], the names on the owner's sheets, which come first; `text`: how one was read. */
export function nameShapes(own = []) {
  const shapes = new Map()
  for (const { label, name, text = label } of own) if (bare(text)) shapes.set(bare(text), { shape: bare(text), label, name, cost: 0 })
  for (const { way, label, name } of WAYS) {
    const shape = bare(way)
    if (shape && !shapes.has(shape)) shapes.set(shape, { shape, label: label === name ? name : nice(way), name, cost: EXERCISE.get(name).muscle === 'cardio' ? 2 : 0 })
  }
  return [...shapes.values()]
}

/** [{ shape, notation, cost }]; public/js/notation.js reads every `notation`. */
export const SET_SHAPES = (() => {
  const shapes = new Map()
  const add = (shape, notation, cost) => { if (cost < (shapes.get(shape)?.cost ?? 99)) shapes.set(shape, { shape, notation, cost }) }
  const COUNT = { 3: 0, 4: 0.2, 2: 0.7, 5: 0.8, 1: 1.5, 6: 2.5 }
  const REPS = { 8: 0, 10: 0, 12: 0.3, 6: 0.3, 15: 0.5, 5: 0.9, 20: 0.8, 30: 1, 4: 1.5, 25: 1.5, 3: 2 }
  const RANGES = { '6-8': 0, '8-10': 0, '10-12': 0, '5-6': 0.3, '12-15': 0.3, '15-20': 0.3, '20-30': 0.3, '12-20': 0.8, '4-6': 0.8, '10-15': 1 }

  for (const [n, few] of Object.entries(COUNT)) {
    for (const [r, usual] of Object.entries(REPS)) {
      const cost = few + usual
      add(`${n}X${r}`, `${n}x${r}`, cost)
      // Two columns of a table, "4   8": sheets typed on a computer.
      add(`${n} ${r}`, `${n}x${r}`, cost + 1.5)
      for (const drop of [6, 8, 10]) {
        if (drop > r) continue
        for (const word of ['SC', 'SCARICO']) for (const pct of [30, 20]) add(`${n}X${r}+${drop}${word}${pct}%`, `${n}x${r}+${drop} sc. ${pct}%`, cost + 0.6 + (drop !== Number(r)) * 0.8 + (pct !== 30) * 1.5 + (word !== 'SC') * 1.2)
      }
      for (const times of [1, 2, 3]) add(`${n}X${r}${'+ES'.repeat(times)}`, `${n}x${r}${'+ES'.repeat(times)}`, cost + 0.8 + Math.abs(times - 2) * 0.7)
      add(`${n}X${r}+1SET21`, `${n}x${r}+1 set 21`, cost + 1)
      for (const down of [4, 6, 8]) add(`${n}X${r}+${down}+${down}`, `${n}x${r}+${down}+${down}`, cost + 1 + (down !== Number(r)) * 1.5)
      add(`${n}X${r}PAUSA30"MAXPAUSA20"MAX`, `${n}x${r} pausa 30" max pausa 20" max`, cost + 1.5)
      add(`${n}X${r}PAUSA20"MAX`, `${n}x${r} pausa 20" max`, cost + 2.5)
      if (r >= 20) add(`${n}X${r}"`, `${n}x${r}"`, cost + 0.2)
    }
    for (const s of [40, 45, 60, 90]) add(`${n}X${s}"`, `${n}x${s}"`, few + 0.6)
    add(`${n}X30-60"`, `${n}x30-60"`, few + 0.8)
    for (const [range, usual] of Object.entries(RANGES)) for (const shape of [range, range.replace('-', '/')]) for (const by of ['X', ' ']) add(`${n}${by}${shape}`, `${n}x${range}`, few + usual + (by === 'X' ? 0.5 : 2))
    for (const word of ['ES', 'ESAUR', 'ESAURIM', 'MAX']) {
      add(`${n}X${word}`, `${n}xES`, few + 0.8)
      add(`${n}SETX${word}`, `${n}xES`, few + 1.5)
    }
    for (const word of ['SETISOMIX', 'XISOMIX']) add(`${n}${word}`, `${n}x isomix`, few + 0.8)
    for (const word of ['SETASCAL', 'SETASCALARE']) add(`${n}${word}`, `${n} a scalare`, few + 0.8)
  }

  // Repetitions of each set. The usual ones, then any that never goes up.
  const usual = { '10-8-8-6': 0, '8-6-4-8': 0, '8-8-6-6': 0, '10-8-6-4': 0, '12-10-8-6': 0.3, '10-10-8-8': 0.5, '8-6-4': 0.7, '10-8-6': 0.7, '12-10-8': 0.7, '12-10-8-12': 1, '10-8-6-10': 1, '15-12-10-8': 1, '12-10-10-8': 1, '12-12-10-10': 1,
    // The heaviest first.
    '6-6-8-10': 0.3, '6-8-10': 1, '6-8-10-12': 1, '6-6-8-8': 1, '8-8-10-12': 1, '8-10-12': 1, '8-10-12-15': 1 }
  for (const [list, cost] of Object.entries(usual)) add(list, list, cost)
  const numbers = [15, 12, 10, 8, 6, 5, 4, 3, 2]
  const grow = (list) => {
    if (list.length >= 3 && new Set(list).size > 1) add(list.join('-'), list.join('-'), 2.2 + (list.length !== 4) * 0.5)
    if (list.length < 4) for (const n of numbers) if (n <= list.at(-1) && list.at(-1) - n <= 5) grow([...list, n])
  }
  for (const n of numbers) grow([n])
  for (const [a, b, c] of [[6, 4, 2], [8, 6, 4], [10, 8, 6], [5, 3, 1]]) add(`${a}-${b}-${c}X2`, `${a}-${b}-${c}x2`, 1)

  // Repetitions alone: the number of sets is on a brace.
  for (const r of [8, 10, 12, 15, 20, 30, 6, 25]) add(String(r), `${r} rip.`, 2.5)
  for (const [range, cost] of Object.entries(RANGES)) for (const shape of [range, range.replace('-', '/')]) add(shape, `${range} rip.`, cost + 1.2)
  for (const s of [20, 30, 45, 60]) add(`${s}"`, `${s}"`, 2)
  add('30-60"', '30-60"', 1.5)
  add('20-30"', '20-30"', 2.2)
  add('ES', 'ES', 3)
  return [...shapes.values()]
})()
