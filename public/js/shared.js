// Rules shared by the server (reading, suggestions) and the app (what is shown).

/** The calendar day of a moment where the app runs: "2026-12-23". */
export function dayOf(time = Date.now()) {
  const d = new Date(time)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The name of a workout until a day of the sheet joins it. */
export const FREE = 'Allenamento libero'

const STEP = { bilanciere: 2.5, manubri: 2, macchina: 5, cavo: 2.5, corpo: 2.5 }
export const EQUIPMENT = Object.keys(STEP)

/** Smallest useful jump in kg around a weight. */
export function stepFor(equipment, kg = 0) {
  // Dumbbells of the owner's gym: every kg up to 20, then every 2.
  if (equipment === 'manubri' && kg < 20) return 1
  return STEP[equipment] ?? 2.5
}

const SPENT = 0.8 // repetitions that every set takes from the next ones

/**
 * The part of the most that can be lifted once that some repetitions allow, by the Epley formula: 0,79 for 8. Three or four
 * sets are the usual ones and change nothing; with more of them it is less, with one or two a little more.
 */
export function share(reps, sets = 3) {
  const more = sets > 4 ? sets - 4 : Math.min(0, sets - 3)
  return 1 / (1 + Math.max(0, Math.min(reps + SPENT * more, 30)) / 30)
}

/** The weight to put on for a whole load, as it is noted and among the ones there are. bar: kg of the bar; step: smallest change around a weight. */
export function plates(load, { bar, perSide, step }) {
  const kg = perSide ? Math.max(0, (load - bar) / 2) : load
  const unit = step(kg)
  const near = Math.max(unit, Math.round(kg / unit) * unit)
  // With big steps the closest weight can be too much: then the one below.
  return near > unit && (perSide ? 2 * near + bar : near) > 1.1 * load ? near - unit : near
}

/** The weight to use today for some sets of some repetitions, out of a strength as server/forecast.js tells it: { kg, bar, perSide, step }. */
export const weightFor = (strength, equipment, sets, reps) => plates(strength.kg * share(reps, sets), { ...strength, step: (kg) => Math.min(stepFor(equipment, kg), strength.step ?? Infinity) })

/** Repetitions asked for set number `n` (from 0): { min, max }, or null when the plan does not say. */
export function goal(item, n = 0) {
  if (item.scheme?.length) {
    const reps = item.scheme[Math.min(n, item.scheme.length - 1)]
    return { min: reps, max: reps }
  }
  return item.repsMin ? { min: item.repsMin, max: item.repsMax ?? item.repsMin } : null
}

const nearest = (equipment, kg) => {
  const step = stepFor(equipment, kg)
  return Math.max(step, Math.round(kg / step) * step)
}

/** How many lighter weights follow the main one in every set: "6+6+6" is done with three, "+8 sc. 30%" with two. */
export const drops = ({ finish }) => (finish?.type === 'drop' ? 1 : finish?.type === 'scalare' ? finish.reps?.length ?? 2 : 0)

/**
 * Weights to use right after the main one, when a set goes on without a pause. The ones noted on the sheet
 * (finish.weights) follow the main weight when it changes; the missing ones are worked out.
 */
export function lighter(item, kg) {
  const noted = drops(item) ? item.finish.weights ?? [] : []
  if (!noted.length) return workedOut(item, kg)
  const from = item.weights?.[0]
  const own = noted.map((w) => (!kg || !from || from === kg ? w : Math.min(kg, nearest(item.equipment, (w * kg) / from))))
  return [...own, ...workedOut(item, kg).slice(own.length).filter((w) => w < own.at(-1))]
}

function workedOut(item, kg) {
  if (!kg || !item.finish) return []
  if (item.finish.type === 'drop') return [nearest(item.equipment, kg * (1 - item.finish.pct / 100))]
  if (item.finish.type === 'scalare') {
    const cut = nearest(item.equipment, kg * 0.2)
    return Array.from({ length: item.finish.reps?.length ?? 2 }, (_, n) => kg - (n + 1) * cut).filter((w) => w > 0)
  }
  return []
}

/**
 * "12-20" on a sheet is a range or two sets, 12 and then 20: the two numbers,
 * smallest first, of an item that can be read both ways; otherwise null.
 */
export function twoNumbers(item) {
  if (item.scheme) return item.scheme.length === 2 && item.scheme[0] < item.scheme[1] ? item.scheme : null
  return item.repsMin && !item.timed && item.repsMin < item.repsMax ? [item.repsMin, item.repsMax] : null
}

/** 'isohold 2"': every repetition is held in contraction for that long. */
export const held = ({ hold }) => (hold ? `isohold ${hold}"` : '')

/**
 * What to do, in two parts: the sets with their repetitions, and how they are done or what goes on after each of them.
 * ["4 × 6-8", ""], ["8-6-4-8", ""], ["3 × 8", "+ ES + ES"], ["3 × 8", "+ 8 sc. 30%"], ["4 × 6+6+6", "a scalare"], ["3 × 10", 'isohold 2"']
 */
export function targetParts(item) {
  const [sets, more] = setsOf(item)
  return [sets, [more, held(item)].filter(Boolean).join(' ')]
}

function setsOf(item) {
  const { finish } = item
  if (finish?.type === 'isomix') return [`${item.sets ?? 1} × isomix`, '']
  const unit = item.timed ? ' s' : ''
  const range = item.repsMin ? `${item.repsMin === item.repsMax ? item.repsMax : `${item.repsMin}-${item.repsMax}`}${unit}` : ''
  const base = item.scheme?.length ? item.scheme.join(item.scheme.length === 2 ? ' + ' : '-')
    : range ? (item.sets ? `${item.sets} × ${range}` : item.timed ? range : `${range} rip.`)
      : finish?.type === 'es' ? `${item.sets ?? 1} × ES`
        : item.sets ? `${item.sets} serie` : ''
  if (finish?.type === 'scalare') return finish.reps && range ? [`${base}+${finish.reps.join('+')}`, 'a scalare'] : [`${item.sets ?? 1} a scalare`, '']
  if (finish?.type === 'drop') return [base, `+ ${finish.reps} sc. ${finish.pct}%`]
  if (finish?.type === 'es' && range) return [base, '+ ES '.repeat(finish.times).trim()]
  return [base, '']
}

/** The same on one line, as a trainer writes it: "3 × 8 + 8 sc. 30%". */
export const target = (item) => targetParts(item).filter(Boolean).join(' ')

/**
 * Day a sheet was started, as "2026-09-24", from the date written on it.
 * Without a year ("24·09") sheets are assumed to be loaded in order: it is the
 * first such day after the last sheet loaded, or the most recent one.
 */
export function sheetDay(date, today, last = null) {
  if (!date) return today
  const text = (year) => `${year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`
  if (date.year) return text(date.year)
  if (last) {
    const year = Number(last.slice(0, 4))
    const next = text(year) > last ? text(year) : text(year + 1)
    if (next <= today) return next
  }
  const year = Number(today.slice(0, 4))
  return text(year) <= today ? text(year) : text(year - 1)
}

/** Name of a sheet whose date was not found. */
export const UNDATED = 'Scheda senza data'

/** Proposed name of a sheet, the day it was started: "2022-07-15" -> "15/07/2022" */
export const planName = (startedOn) => startedOn.split('-').reverse().join('/')

/** Lowercase letters and digits, words apart: "Croci ai cavi." -> "croci ai cavi" */
export const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

/** Whether a text has all the words of a search, also when they are not complete: (text) => boolean. */
export function searching(query) {
  const words = plain(query).split(' ').filter(Boolean)
  return (text) => words.every((w) => plain(text).includes(w))
}

/**
 * An exercise looked up in all the sheets: the same list of { items }, with only the ones it is about. By the trainer's name
 * on that sheet, or by the name and the muscle of the standard exercise. exercises: the ones of the state.
 */
export function lookUp(sheets, exercises, query) {
  const has = searching(query)
  const keep = (fits) => sheets.map((s) => ({ ...s, items: s.items.filter(fits) })).filter((s) => s.items.length)
  const those = (test) => new Set(exercises.filter(test).map((e) => e.id))
  const named = those((e) => has(`${e.name} ${e.muscle} ${e.exact}`) || e.own.some(has) || e.aliases.some((a) => plain(a) === plain(query)))
  const found = keep((i) => named.has(i.exerciseId) || has(`${i.label} ${i.name}`))
  if (found.length) return found
  // Part of a built-in synonym only when nothing is called so: "lat mach" is not the "lateral raise machine".
  const similar = those((e) => e.aliases.some(has))
  return keep((i) => similar.has(i.exerciseId))
}

/** The same name written another way ("Planck", "Dips", "Croci cavi"): not worth showing next to the standard one. */
export function sameName(a, b) {
  const words = [a, b].map((s) => plain(s).split(' ').filter((w) => !/^(con|ai|al|alla|alle|su|a|di|da)$/.test(w)).map((w) => w.replace(/(es|s|h?[aeio]+)$/, '')))
  const [x, y] = words.map((list) => list.join(''))
  if (x === y) return true
  // One more word is one more thing to know: "Curl bilanciere EZ", "Lat machine fr".
  if (words[0].length !== words[1].length || x.slice(0, 2) !== y.slice(0, 2)) return false
  let row = Array.from({ length: y.length + 1 }, (_, j) => j)
  for (let i = 1; i <= x.length; i++) {
    const next = [i]
    for (let j = 1; j <= y.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))
    row = next
  }
  // One letter, two in a long name.
  return row[y.length] <= Math.max(1, Math.floor(Math.max(x.length, y.length) / 7))
}

/**
 * The days of a sheet after an exercise was moved to place `at` of a day, counted without it. Exercises done in turn stay
 * together: one put between them joins them, one taken away leaves them.
 */
export function moveItem(days, key, dayKey, at) {
  const turn = new Map()
  let last = 0
  for (const { items } of days) items.forEach((i, n) => turn.set(i.key, n && items[n - 1].linked ? last : ++last))
  const item = days.flatMap((d) => d.items).find((i) => i.key === key)
  return days.map((d) => {
    const items = d.items.filter((i) => i !== item)
    if (d.key === dayKey) {
      const [before, after] = [items[at - 1], items[at]]
      if (before && after && turn.get(before.key) === turn.get(after.key)) turn.set(key, turn.get(before.key))
      items.splice(at, 0, item)
    }
    return { ...d, items: items.map((i, n) => ({ ...i, linked: n < items.length - 1 && turn.get(i.key) === turn.get(items[n + 1].key) })) }
  })
}

/** The exercises of a workout with the ones done in turn together: [[a], [b, c], [d]]. */
export function turnsOf(items) {
  const turns = []
  items.forEach((i, n) => (items[n - 1]?.linked ? turns.at(-1).push(i) : turns.push([i])))
  return turns
}

/** The exercises of a workout as they were put in order: keys, all the ones there were then. One that came later goes to the end. */
export function arrange(items, keys) {
  const at = new Map(keys.map((key, n) => [key, n]))
  const place = (turn) => Math.min(...turn.map((i) => at.get(i.key) ?? keys.length))
  return turnsOf(items).sort((a, b) => place(a) - place(b)).flat()
}

/** The same exercises after one was moved, with the ones done in turn with it, to place `to` among the other turns. */
export function moveTurn(items, key, to) {
  const turns = turnsOf(items)
  const mine = turns.find((t) => t.some((i) => i.key === key))
  const others = turns.filter((t) => t !== mine)
  return [...others.slice(0, to), mine, ...others.slice(to)].flat()
}
