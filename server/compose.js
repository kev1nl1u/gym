import { WAYS, nice, rankExercises, similarity } from './names.js'
import { fromNotation, nameUntitled, pairUp, lighterWeights, startingWeights } from './plan.js'
import { plain } from '../public/js/shared.js'

// The photos of a sheet, as ocr/ocr.py reads them, made into a plan. Every line comes with the names
// and the notations that explain it best: here they are weighed together with the lines around them.

const SCALE = 0.35 // from the scores of the reader to logarithms of a probability
const SURE_NAME = 0.8
const SURE_SETS = 0.5

const logSum = (list) => { const top = Math.max(...list); return top + Math.log(list.reduce((a, v) => a + Math.exp(v - top), 0)) }
const shares = (scores) => {
  const all = logSum(scores.map(([, v]) => v))
  return scores.map(([key, v]) => [key, Math.exp(v - all)]).sort((a, b) => b[1] - a[1])
}
/** The first of each kind: the reader gives several ways of writing the same thing, best first. */
const distinct = (list, key) => {
  const seen = new Set()
  return list.filter((e) => !seen.has(key(e)) && seen.add(key(e)))
}
const count = (s) => (s.toUpperCase().match(/[A-Z0-9]/g) ?? []).length
const letters = (s) => (s.match(/[A-Z]/g) ?? []).length

/**
 * Probability of every name for every line, given the lines before and after: chest exercises come
 * together, biceps follow them, and nothing is done twice in a row.
 */
function weighNames(lines, habits) {
  if (!lines.length) return []
  const own = lines.map((l) => {
    const names = distinct(l.names, (n) => n.name).slice(0, 12)
    return names.map((n) => [n.name, SCALE * (n.score - names[0].score + 0.5 * habits.often(n.name))])
  })
  const step = (a, b) => (a === b ? -2 : 0) + SCALE * 1.6 * habits.next(habits.muscle(a), habits.muscle(b))
  const forward = []
  own.forEach((names, i) => forward.push(new Map(names.map(([n, v]) => [n, v + (i ? logSum([...forward[i - 1]].map(([m, w]) => w + step(m, n))) : 0)]))))
  const back = []
  for (let i = own.length - 1; i >= 0; i--) back[i] = new Map(own[i].map(([n]) => [n, i === own.length - 1 ? 0 : logSum(own[i + 1].map(([m, v]) => v + back[i + 1].get(m) + step(n, m)))]))
  return own.map((names, i) => new Map(shares(names.map(([n]) => [n, forward[i].get(n) + back[i].get(n)]))))
}

/** Probability of every notation: the ones used on the rest of the sheet are a little likelier. */
function weighSets(lines) {
  const own = lines.map((l) => shares(distinct(l.sets, (s) => s.notation).map((s) => [s.notation, SCALE * s.score])))
  const used = new Map()
  for (const sets of own) for (const [s, p] of sets) used.set(s, (used.get(s) ?? 0) + p)
  return own.map((sets) => new Map(shares(sets.map(([s, p]) => [s, 1.7 * Math.log(p + 1e-9) + 0.1 * Math.log(0.35 + used.get(s) - p)]))))
}

/** `"  "  VERT`: the first words are those of the line above. Returns the exercise it makes with them. */
function ditto(line, above) {
  const { written } = line
  if (!above || !/^(?:[\s"'.]*[ULIXVN]{0,2}){1,2}[\s"'.]/.test(written)) return null
  const words = plain(above.label).split(' ')
  const rest = plain(written).split(' ').filter((w) => w.length > 2)
  let best = null
  for (const way of WAYS) {
    const own = plain(way.way).split(' ')
    let same = 0
    while (same < own.length - 1 && own[same] === words[same]) same++
    const left = own.slice(same)
    const score = same ? similarity(left.join(' '), rest.slice(0, left.length).join(' ')) + 0.05 * same : 0
    if (score > 0.65 && score > (best?.score ?? 0)) best = { ...way, score }
  }
  return best
}

/** What the trainer wrote after the sets: { kg, perSide, notes, round, hold }. A weight counts only beside "KG", and read twice alike. */
function readTail({ tail, text }) {
  const good = tail.filter(([, fit]) => fit < 1.2).map(([token]) => token)
  const plainly = (n) => new RegExp(`(?<![\\d.,])${n.replace(',', '[.,-]')}\\s*KG|KG\\s*${n.replace(',', '[.,-]')}(?!\\w|[.,]\\w|\\W{0,2}\\d)`).test(text)
  const out = { kg: [], perSide: false, notes: [], round: null, hold: null }
  good.forEach((token, i) => {
    const alternate = /^X([2-5])(?:\/([2-5]))?(?:ALT)?$/.exec(token)
    const held = /^ISO(\d)/.exec(token)
    if (alternate) out.round = Number(alternate[2] ?? alternate[1])
    else if (held) out.hold = Number(held[1])
    else if (token === 'L') out.notes.push('lento')
    else if (token === 'STESSOCARICO') out.notes.push('stesso carico')
    else if (token === 'XBRACCIO') out.notes.push('per braccio')
    else if (token === 'XLATO' && !good.includes('KG')) out.notes.push('per lato')
    else if (token === 'XLATO' || token === 'XP') out.perSide = true
    else if (/^\d/.test(token) && !out.kg.length && (good[i - 1] === 'KG' || good[i + 1] === 'KG') && plainly(token)) out.kg.push(Number(token.replace(',', '.')))
  })
  return out
}

/** A title such as "ADDOME B": { which: 'B' or '' }, or null. */
function abs(text) {
  const word = /^\W*([A-Z0-9]{4,})/.exec(text)?.[1]
  if (!word || similarity(word.slice(0, 6).toLowerCase(), 'addome') < 0.5 || !/^A?.?D/.test(word)) return null
  return { which: /[^A-Z]([A-D])\W*$/.exec(text)?.[1] ?? /^\W*ADDOM.([A-D])\W*$/.exec(text)?.[1] ?? '' }
}

const DAYS = ['GIORNO', 'SEDUTA', 'SESSIONE', 'ALLENAMENTO', 'WORKOUT', 'DAY']
const WEEK = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica']

/** The name of the day in a title such as "GIORNO B", "DAY 2" or "LUNEDI", or null. Sheets typed on a computer have them. */
function dayTitle({ text, setsFit }) {
  if (setsFit !== null && setsFit < 0.6 && /\dX\d/.test(text)) return null
  const written = text.replace(/[^A-Z0-9]/g, '')
  const starts = (word) => (word.length < 4 ? written.startsWith(word) : similarity(written.slice(0, word.length).toLowerCase(), word.toLowerCase()) > 0.6)
  const week = WEEK.find((d) => starts(d.normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase()))
  if (week && written.length < week.length + 3) return week
  const word = DAYS.find(starts)
  const which = word && /^([A-H1-7])(?![0-9])/.exec(written.slice(word.length))?.[1]
  return which ? `Giorno ${which}` : null
}

/**
 * How sure it is that a line is an exercise of the list: 2, 1 when it has to be confirmed, or 0. Its
 * name has to explain most of what is written there, and to be read better when it is short: three
 * letters are found everywhere.
 */
function recognise(line) {
  const [best] = line.names
  const size = count(best.label)
  const written = count(line.label) + (/^\W*[A-H0-9]{0,2}\W*$/.test(line.head) ? 0 : count(line.head))
  line.share = size / Math.max(size, written)
  if (line.share < 0.5) return 0
  if (line.fit < (size <= 4 ? 0.45 : size <= 6 ? 0.8 : 1.3)) return 2
  // Clear sets after it: an exercise for sure, though badly written.
  return line.setsFit !== null && line.setsFit < 0.3 && line.fit < (size <= 4 ? 1.1 : 2) ? 1 : 0
}

/** True when the page has a date, or lines above the first exercise: it is the front of the sheet. */
export const isFront = (page) => page.lines.some((l) => l.date) || page.lines.slice(0, 2).filter((l) => recognise(l) < 2 && !abs(l.text)).length === 2

/** The exercises of a page as they look before the lines around them are weighed. */
export const namesOn = (page) => page.lines.filter((l) => !l.date && recognise(l) === 2).map((l) => l.names[0].name)

/**
 * pages: [{ photo, lines }] of one sheet; habits: see habits.js. `names` of a line: [{ label, name, score }],
 * `sets`: [{ notation, score }]. Returns { date, days, unread, text }.
 */
export function composePlan(pages, habits) {
  const ordered = [...pages].sort((a, b) => isFront(b) - isFront(a))
  // Above the first exercise of a front there are the date and the name of the owner.
  const starts = ordered.map((page) => (isFront(page) ? Math.max(0, page.lines.findIndex((l) => abs(l.text) || dayTitle(l) || recognise(l) === 2)) : 0))
  const date = ordered.flatMap((page, n) => page.lines.slice(0, starts[n])).find((l) => l.date)?.date
  const lines = ordered.flatMap((page, n) => page.lines.slice(starts[n]).map((l, i) => ({ ...l, photo: page.photo, page: n, first: i === 0 })))

  const exercises = []
  for (const line of lines) {
    line.day = dayTitle(line)
    if (line.day) continue
    // Before the first exercise of its day, or alone; but "ADDOME AL CAVO 4x30" is an exercise.
    const before = abs(line.head)
    line.title = before ?? (line.setsFit === null || recognise(line) < 2 ? abs(line.text) : null)
    if (before) line.head = ''
    else if (line.title) continue
    line.known = recognise(line)
    const next = !line.known && ditto(line, exercises.at(-1) && { label: exercises.at(-1).names[0].label })
    // Some other words followed by sets: an exercise the list does not have.
    if (!line.known && !next && (line.setsFit === null || line.setsFit > 0.7 || letters(line.label) < 4)) continue
    if (line.setsFit === null && line.fit > 0.35) continue
    if (next) line.names = [{ label: next.label, name: next.name, score: line.names[0].score + 6 }, ...line.names]
    line.ditto = Boolean(next)
    exercises.push(line)
  }
  const names = weighNames(exercises, habits)
  const sets = weighSets(exercises)

  exercises.forEach((line, i) => {
    const byName = [...names[i]]
    const written = (name) => line.names.find((n) => n.name === name)?.label
    const unknown = !line.known && !line.ditto
    const [name, sure] = byName[0]
    const label = unknown ? nice(line.label.toLowerCase()).slice(0, 80) : written(name)
    const [[notation, certain]] = line.setsFit === null ? [[null, 0]] : [...sets[i]]
    const tail = readTail(line)
    const checkSets = certain < SURE_SETS || line.setsFit > 0.6 || line.loose > 6
    const checkName = unknown || sure < SURE_NAME || (!line.ditto && (line.known < 2 || line.share < 0.7))
    const others = unknown ? rankExercises(line.label).map((r) => r.name) : byName.map(([n]) => n)
    line.item = {
      label, name: unknown ? label : name, ...fromNotation(notation), hold: tail.hold, rest: null, weights: tail.kg, perSide: tail.perSide, linked: false, notes: tail.notes.join(', '),
      // To remember a correction: what was read, and what it was taken for.
      read: line.label, proposed: name,
      unknown, check: checkName || checkSets, checkSets,
      guesses: checkName ? others.slice(0, 5).map((n) => ({ label: unknown ? label : written(n) ?? n, name: n })) : [],
      setsGuesses: checkSets && notation ? [...sets[i].keys()].slice(0, 5) : [],
      strip: stripOf(line.photo, line),
    }
    turns(line.item, tail.round)
  })
  // The "x3 alt" of a brace can be between two lines: it is a line of its own.
  lines.forEach((line, i) => {
    const round = !line.item && /X\s*([2-5])/.exec(line.text)
    if (!round) return
    line.used = true
    for (const other of [lines[i - 1], lines[i + 1]]) if (other?.item) turns(other.item, Number(round[1]))
  })
  for (const { item } of exercises) Object.assign(item, { drops: lighterWeights(item, item.weights), weights: startingWeights(item, item.weights) })

  const days = splitDays(lines)
  for (const d of days) {
    pairUp(d.items)
    for (const item of d.items) item.check = item.unknown || item.checkSets || item.guesses.length > 0
  }
  const unread = lines.filter((l) => !l.item && !l.title && !l.day && !l.used && letters(l.text) > 2).map((l) => ({ text: l.text, strip: stripOf(l.photo, l) }))
  return {
    date: date ? { day: date[0], month: date[1], year: date[2] } : null,
    days: nameUntitled(days), unread,
    text: lines.map((l) => l.text).join('\n'),
  }
}

/** Where a line is: on the photo of the sheet, and its own picture among those of the rows (server/ocr.js). */
const stripOf = (photo, { box, view }) => ({ photo, box, view })

/**
 * The same plan with the pictures of its rows as they were made by the last reading, and the isohold of the exercises
 * checked before the reader knew about it. pages: [{ photo, lines }].
 */
export function freshStrips(plan, pages) {
  const middle = ([, y, , h]) => y + h / 2
  const fresh = (x) => {
    const lines = pages.find((p) => p.photo === x.strip?.photo)?.lines ?? []
    if (!lines.length) return x
    const far = (l) => Math.abs(middle(l.box) - middle(x.strip.box))
    const line = lines.reduce((best, l) => (far(l) < far(best) ? l : best))
    return { ...x, strip: stripOf(x.strip.photo, line), ...(x.sets !== undefined && x.hold === undefined && { hold: readTail(line).hold }) }
  }
  return { ...plan, days: plan.days.map((d) => ({ ...d, items: d.items?.map(fresh) })), unread: plan.unread.map(fresh) }
}

/** Repetitions beside a brace: how many times they are done is written once for all of them. */
function turns(item, round) {
  if (!round || !item.lone) return
  Object.assign(item, { round: true, sets: round, scheme: null })
  delete item.lone
  delete item.pair
}

/** Days: from their titles, from "A:" and "Addome B", from a line drawn across the sheet, or from the turn of the page. */
function splitDays(lines) {
  const days = []
  let day = null
  const open = (name, untitled = false) => {
    day = days.find((d) => d.name === name && !d.untitled)
    if (!day) days.push(day = { name, items: [], untitled })
  }
  const lettered = () => days.filter((d) => /^Giorno/.test(d.name) && !d.untitled).length
  const next = () => String.fromCharCode(65 + lettered())
  // The big letter of a day sticks out to the left of the names under it.
  const edge = new Map()
  for (const page of new Set(lines.map((l) => l.page))) {
    const starts = lines.filter((l) => l.page === page && l.item).map((l) => l.ends[0]).sort((a, b) => a - b)
    edge.set(page, starts[starts.length >> 1] ?? 0)
  }
  // Letters or rules, never both: with letters, a rule and a new page mean nothing more.
  const mark = (line) => {
    if (!line.item || line.title) return null
    const letter = /^\W*([A-H])[I1L]?\W*$/.exec(line.head)?.[1]
    const out = line.ends[0] < edge.get(line.page) - 0.018
    if (letter && (out || /[).:]/.test(line.head)) && letter >= next()) return letter
    return out && count(line.head) > 0 && !/^\W*\d\W*$/.test(line.head) ? next() : /^\W*[)}:]/.test(line.head) && out ? next() : null
  }
  const titled = lines.some((l) => l.day)
  const explicit = !titled && lines.some((l) => l.item && /^\W*[A-C][I1L]?\W*$/.test(l.head) && l.ends[0] < edge.get(l.page) - 0.018)
  for (const line of lines) {
    const letter = explicit && mark(line)
    if (line.day) open(line.day)
    else if (line.title) open(line.title.which ? `Addome ${line.title.which}` : days.some((d) => d.name === 'Addome A') ? 'Addome B' : 'Addome')
    else if (letter) open(`Giorno ${letter}`)
    else if (!titled && !explicit && day && !day.untitled && /^Giorno/.test(day.name) && (line.rule || (line.first && line.page && lettered() === 2))) open(`Giorno ${next()}`)
    if (!line.item) continue
    if (!day) open('Giorno A', explicit || titled)
    day.items.push(line.item)
  }
  return days
}
