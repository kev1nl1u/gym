import { composePlan, isFront, namesOn } from './compose.js'
import { parsePlan } from './parse.js'
import { planName, sheetDay, UNDATED } from '../public/js/shared.js'

// Photos are uploaded many at a time, front and back of several sheets: here they are put together.

const day = (time) => new Date(time).toLocaleDateString('sv-SE')

/** How much of two pages is the same, in the same order: 0 to 1. */
function overlap(a, b) {
  const row = Array(b.length + 1).fill(0)
  for (const x of a) {
    let corner = 0
    for (let j = 1; j <= b.length; j++) [corner, row[j]] = [row[j], x === b[j - 1] ? corner + 1 : Math.max(row[j], row[j - 1])]
  }
  return (2 * row.at(-1)) / Math.max(1, a.length + b.length)
}

const look = (page) => ({ ...page, front: isFront(page), date: page.lines.find((l) => l.date)?.date ?? null, names: namesOn(page) })

/** Two photos of the same page, taken again for the new weights. */
function isCopy(a, b) {
  if (a.front !== b.front) return false
  const sameDate = a.date && b.date ? a.date[0] === b.date[0] && a.date[1] === b.date[1] : null
  return overlap(a.names, b.names) >= (sameDate ? 0.5 : sameDate === null ? 0.8 : 0.9)
}

/** Photos of the same side of a sheet together: [[page, ...], ...]. */
function sidesOf(pages) {
  const sides = []
  for (const page of pages) {
    const same = sides.find((side) => side.some((p) => isCopy(p, page)))
    if (same) same.push(page)
    else sides.push([page])
  }
  return sides
}

/** True when the page is another photo of one of the others. */
export const copyOf = (page, others) => others.map(look).some((p) => isCopy(p, look(page)))

/**
 * The sheets in a pile of photos. pages: [{ photo, at, ink, lines }], `at` being when each was taken or
 * uploaded. Returns [[page, ...], ...], every sheet with its front first and the photos of the same page together.
 */
export function sortSheets(pages, habits) {
  const pile = pages.map(look)
  const sides = sidesOf([...pile].sort((a, b) => a.at - b.at || a.photo - b.photo))
  const [fronts, backs] = [sides.filter((s) => s[0].front), sides.filter((s) => !s[0].front)]
  const score = (front, back) => Math.max(...front.flatMap((f) => back.map((b) => likeness(f, b, habits) + closeness(f, b, pile))))
  const table = fronts.map((f) => backs.map((b) => score(f, b)))
  const own = couple(table)
  return [
    ...fronts.map((front, i) => [...front, ...(backs[own[i]] ?? [])]),
    ...backs.filter((_, j) => !own.includes(j)),
  ].sort((a, b) => sides.indexOf(sides.find((s) => s[0] === a[0])) - sides.indexOf(sides.find((s) => s[0] === b[0])))
}

/** How much two pages look like front and back of one sheet: same ink, the exercises go on from one to the other, none is on both. */
function likeness(front, back, habits) {
  const ink = front.ink && back.ink ? 1.5 - Math.min(15, ((front.ink[0] - back.ink[0]) / 1.5) ** 2 + ((front.ink[1] - back.ink[1]) / 2.5) ** 2 + ((front.ink[2] - back.ink[2]) / 0.2) ** 2) / 2 : 0
  const [last, first] = [front.names.at(-1), back.names[0]]
  const next = last && first ? habits.next(habits.muscle(last), habits.muscle(first)) + 2.4 : 0
  return ink + next - 1.5 * back.names.filter((n) => front.names.includes(n)).length
}

/** Front and back are photographed one after the other. Some files do not say when: the order of the upload counts too. */
function closeness(front, back, pile) {
  const steps = [(a, b) => a.at - b.at || a.photo - b.photo, (a, b) => a.photo - b.photo].map((order) => {
    const list = [...pile].sort(order)
    return list.indexOf(back) - list.indexOf(front)
  })
  return steps.includes(1) ? 2 : steps.includes(-1) ? 1.5 : 0
}

const TOO_DIFFERENT = -2.5

/** The best way to give every row of the table a column of its own: [column or undefined, ...]. */
function couple(table) {
  const own = table.map(() => undefined)
  const value = (i, j) => (j === undefined ? TOO_DIFFERENT : table[i][j])
  const columns = table[0]?.length ?? 0
  for (let better = true; better;) {
    better = false
    for (let i = 0; i < table.length; i++) {
      for (let j = 0; j < columns; j++) {
        // Takes a column, from another row too, which takes the one left free in exchange.
        const other = own.indexOf(j)
        if (other === i) continue
        const now = value(i, own[i]) + (other >= 0 ? value(other, j) : 0)
        const then = value(i, j) + (other >= 0 ? value(other, own[i]) : 0)
        if (then > now + 1e-9) {
          if (other >= 0) own[other] = value(other, own[i]) > TOO_DIFFERENT ? own[i] : undefined
          own[i] = j
          better = true
        }
      }
      if (value(i, own[i]) < TOO_DIFFERENT) own[i] = undefined
    }
  }
  return own
}

/** The page to read among photos of the same one: the latest, unless an older one is clearer. */
function clearest(copies) {
  const clear = (page) => page.lines.filter((l) => l.fit < 0.35 && l.setsFit !== null && l.setsFit < 0.35).length
  const best = Math.max(...copies.map(clear))
  return copies.findLast((page) => clear(page) >= 0.85 * best)
}

/** The plan of a sheet as the editor wants it. pages: its photos, see sortSheets. */
export function draftPlan(pages, habits, today) {
  const { date, days, unread, text } = composePlan(sidesOf(pages.map(look)).map(clearest), habits)
  // Without a year it is the latest one before the photo was taken.
  const startedOn = sheetDay(date, [day(Math.min(...pages.map((p) => p.at))), today].sort()[0])
  return { ...planOn(date, startedOn), days: days.length ? days : [{ name: 'Giorno A', items: [] }], unread, rawText: text }
}

const planOn = (date, startedOn) => ({
  name: date ? planName(startedOn) : UNDATED, startedOn,
  dateDoubt: !date ? 'Data non trovata sul foglio.' : !date.year ? 'Anno non indicato sul foglio.' : null,
})

/** The same from typed text. `extra`: the names on the owner's sheets. */
export function typedPlan(text, extra, today) {
  const { date, days, unread } = parsePlan(text, extra)
  const startedOn = sheetDay(date, today)
  return { ...planOn(date, startedOn), name: planName(startedOn), days: days.length ? days : [{ name: 'Giorno A', items: [] }], unread, rawText: text, typed: true }
}
