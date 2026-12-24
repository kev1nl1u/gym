import test from 'node:test'
import assert from 'node:assert/strict'
import { composePlan, freshStrips } from '../server/compose.js'
import { learnHabits } from '../server/habits.js'
import { nameShapes, SET_SHAPES } from '../server/lexicon.js'
import { nice, rankExercises } from '../server/names.js'
import { draftPlan, sortSheets } from '../server/sheets.js'
import { readNotation } from '../public/js/notation.js'
import { target } from '../public/js/shared.js'

// Lines as ocr/ocr.py finds them on a photo, made here from what is written on the sheet.
let photo = 0
const page = (rows, at = 0) => ({ photo: ++photo, at, lines: rows.map((r, n) => ({ ...r, box: [0.1, 0.05 * n, 0.5, 0.04], ends: [r.out ? 0.02 : 0.1, 0.05 * n, 0.6, 0.05 * n] })) })
const other = (text, date = null) => ({ text, head: '', label: text, written: text, fit: 5, setsFit: null, names: [{ label: 'Lat', name: 'Lat machine', score: -30 }], sets: [{ notation: '30 rip.', score: -30 }], tail: [], rule: false, date })
/** "A:" "PANCA PIANA" "4x8": `doubt` is a second name, nearly as good. */
function row(head, label, sets, { tail = [], doubt, setsDoubt, rule = false, fit = 0 } = {}) {
  const names = rankExercises(label).slice(0, 14).map((r, n) => ({ label: n ? r.label : nice(label), name: r.name, score: -60 * (1 - r.score) }))
  if (doubt) names.splice(1, 0, { label: doubt[0], name: doubt[1], score: names[0].score - 1 })
  const list = sets ? [{ notation: sets, score: 0 }, ...(setsDoubt ?? []).map((notation) => ({ notation, score: -0.2 })), { notation: '2x25', score: -15 }] : [{ notation: '2x25', score: -20 }]
  const text = [head, label, sets, ...tail].filter(Boolean).join(' ')
  return { text, head, label, written: `${head} ${label}`.trim(), fit, setsFit: sets ? 0 : null, names, sets: list, tail: tail.map((t) => [t, 0]), rule, date: null, out: Boolean(head) }
}
const header = (date) => [other('COGNOME'), other('ROSSI MARIO', date)]
const habits = learnHabits()
const say = (plan) => plan.days.map((d) => [d.name, d.items.map((i) => [i.label, target(i), i.linked, i.check])])

const FRONT = [
  row('ADDOME', 'CRUNCH', '15-20 rip.'), row('', 'PLANK', '30-60" ', { tail: [] }), other('X3 ALT'),
  row('A:', 'PANCA PIANA', '8-6-4-8'), row('', 'LOW CHEST', '3x8+8 sc. 30%'),
  row('B:', 'PULL DOWN', '4x6-8', { tail: ['65', 'KG'] }), row('', 'TRIC CORDA', '3x8+ES+ES', { tail: ['12,5', 'KG', 'XLATO'] }),
]
const BACK = [row('', 'FRENCH PRESS', '4x8'), row('C:', 'LEG EXT', '3x10'), row('', 'CALF PRESSA', '4x20', { tail: ['L'] })]

test('a sheet from its two photos, whatever comes first', () => {
  const [front, back] = [page([...header([24, 9, null]), ...FRONT]), page(BACK)]
  const plan = composePlan([back, front], habits)
  assert.deepEqual(plan.date, { day: 24, month: 9, year: null })
  assert.deepEqual(say(plan), [
    ['Addome', [['Crunch', '3 × 15-20', true, false], ['Plank', '3 × 30-60 s', false, false]]],
    ['Giorno A', [['Panca piana', '8-6-4-8', false, false], ['Low chest', '3 × 8 + 8 sc. 30%', false, false]]],
    ['Giorno B', [['Pull down', '4 × 6-8', false, false], ['Tric corda', '3 × 8 + ES + ES', false, false], ['French press', '4 × 8', false, false]]],
    ['Giorno C', [['Leg ext', '3 × 10', false, false], ['Calf pressa', '4 × 20', false, false]]],
  ])
  const items = plan.days.flatMap((d) => d.items)
  // Only a weight beside KG is one; the rest is left to the owner.
  assert.deepEqual(items.filter((i) => i.weights.length).map((i) => [i.label, i.weights]), [['Pull down', [65]], ['Tric corda', [12.5]]])
  assert.deepEqual(items.filter((i) => i.perSide).map((i) => i.label), ['Tric corda'])
  assert.equal(items.at(-1).notes, 'lento')
  assert.equal(items.at(-1).strip.photo, back.photo)
  assert.deepEqual(plan.unread, [])
})

test('sheets typed on a computer: days with a title, sets and repetitions in two columns', () => {
  const days = (titles) => composePlan([page([...header([12, 11, 2026]), other(titles[0]), row('', 'PANCA PIANA', '4x8'), row('', 'CROCI MANUBRI', '3x12'), other(titles[1]), row('', 'SQUAT', '4x8'), other(titles[2]), row('', 'PULLEY', '3x12')])], habits)
  for (const [titles, names] of [
    [['GIORNO A', 'GIORMO B', 'GIORNOC'], ['Giorno A', 'Giorno B', 'Giorno C']],
    [['DAY 1', 'DAY 2', 'DAY 3'], ['Giorno 1', 'Giorno 2', 'Giorno 3']],
    [['LUNEDI', 'MERCOLEDI', 'VENERDI'], ['Lunedì', 'Mercoledì', 'Venerdì']],
    [['ALLENAMENTO A', 'ALLENAMENTO B PETTO', 'ADDOME'], ['Giorno A', 'Giorno B', 'Addome']],
  ]) {
    const plan = days(titles)
    assert.deepEqual([plan.days.map((d) => d.name), plan.days.map((d) => d.items.length), plan.unread], [names, [2, 1, 1], []])
  }
  // The title of the sheet is not a day, and neither is an exercise that begins like one.
  assert.deepEqual(composePlan([page([...header(null), other('SCHEDA ALLENAMENTO'), row('', 'PANCA PIANA', '4x8')])], habits).days.map((d) => d.name), ['Giorno A'])
  const shapes = new Map(SET_SHAPES.map((s) => [s.shape, s]))
  assert.deepEqual([shapes.get('4 8').notation, shapes.get('3 10-12').notation], ['4x8', '3x10-12'])
  assert.ok(shapes.get('4 8').cost > shapes.get('4X8').cost + 1)
})

test('doubts are settled by the exercises around, or said', () => {
  const biceps = [row('', 'BIC ASTA CAVO', '4x8'), row('', 'PANCA SCOTT', '4x8', { doubt: ['Panca', 'Panca piana'] }), row('', 'BIC 2 MAN', '3x10')]
  const chest = [row('', 'CHEST PRESS', '4x8'), row('', 'PANCA', '4x8', { doubt: ['Panca Scott', 'Curl panca Scott'] }), row('', 'LOW CHEST', '3x10')]
  for (const [lines, name] of [[biceps, 'Curl panca Scott'], [chest, 'Panca piana']]) {
    const item = composePlan([page([...header([1, 2, 2026]), ...lines])], habits).days[0].items[1]
    assert.deepEqual([item.name, item.guesses.every((g) => g.name !== undefined)], [name, true])
  }
  const [item] = composePlan([page([...header(null), row('', 'SQUAT', '4x8', { setsDoubt: ['4x6', '4x5'] })])], habits).days[0].items
  assert.deepEqual([item.check, item.checkSets, item.guesses], [true, true, []])
  assert.deepEqual(item.setsGuesses.slice(0, 2), ['4x8', '4x6'])
  // Words the list does not have, before clear sets, are an exercise to be named; without sets they are reported.
  const plan = composePlan([page([...header(null), row('', 'SQUAT', '4x8'), row('', 'ZZKRW BVVQ', '3x10', { fit: 3 }), other('NEGLI ES. CON UN ASTERISCO')])], habits)
  assert.deepEqual(plan.days[0].items.map((i) => [i.unknown, i.check]), [[false, false], [true, true]])
  assert.deepEqual(plan.unread.map((u) => u.text), ['NEGLI ES. CON UN ASTERISCO'])
})

test('quotes stand for the words above', () => {
  const plan = composePlan([page([...header(null), row('', 'LEG CURL', '3x8'), { ...row('" "', 'VERT', '3x12', { fit: 3 }) }])], habits)
  assert.deepEqual(plan.days[0].items.map((i) => [i.name, target(i)]), [['Leg curl', '3 × 8'], ['Leg curl verticale', '3 × 12']])
})

test('the isohold written after the sets', () => {
  const read = page([...header(null), row('', 'PECK', '3x10', { tail: ['ISO2"'] }), row('', 'LEG CURL', '4x8'), row('', 'SHOULDER', '6-6-8-10')])
  const plan = composePlan([read], habits)
  const [day] = plan.days
  assert.deepEqual(day.items.map((i) => [target(i), i.hold, i.check]), [['3 × 10 isohold 2"', 2, false], ['4 × 8', null, false], ['6-6-8-10', null, false]])
  // A draft checked before the reader knew about it gets it from the photo; who took it off keeps it so.
  const before = { ...plan, days: [{ ...day, items: day.items.map(({ hold, ...i }) => i) }] }
  assert.deepEqual(freshStrips(before, [read]).days[0].items.map((i) => i.hold), [2, null, null])
  assert.deepEqual(freshStrips({ ...plan, days: [{ ...day, items: day.items.map((i) => ({ ...i, hold: null })) }] }, [read]).days[0].items.map((i) => i.hold), [null, null, null])
})

test('photos of many sheets are put together', () => {
  const legs = [row('C:', 'SQUAT', '4x8'), row('', 'LEG PRESS', '4x8'), row('', 'CALF PRESSA', '4x20')]
  const arms = [row('C:', 'SHOULDER PRESS', '4x8'), row('', 'ALZ LAT', '3x10'), row('', 'FACE PULL', '3x15')]
  const one = [page([...header([24, 9, null]), ...FRONT]), page(BACK)]
  const two = [page([...header([9, 4, 2026]), ...FRONT.slice(3)]), page(legs)]
  const three = page([...header([4, 11, 2025]), ...FRONT.slice(4), ...arms])
  // The front of the first one again, with the weights of a month later.
  const again = page([...header([24, 9, null]), ...FRONT])
  const sorted = (list) => sortSheets(list, habits).map((s) => s.map((p) => p.photo))
  const [a, b, c, d, e, f] = [...one, ...two, three, again].map((p) => p.photo)
  const inOrder = (list) => list.map((p, at) => ({ ...p, at }))
  assert.deepEqual(sorted(inOrder([...one, ...two, three, again])), [[a, f, b], [c, d], [e]])
  // Backs first; and files whose dates are wrong, uploaded in the right order.
  assert.deepEqual(sorted(inOrder([one[1], one[0], two[1], two[0]])), [[a, b], [c, d]])
  assert.deepEqual(sorted([...one, ...two].map((p, n) => ({ ...p, at: [5, 1, 3, 2][n] }))).toSorted((x, y) => x[0] - y[0]), [[a, b], [c, d]])
  // In no order at all, the ink tells: a back alone first, its front the last one of the pile.
  const [blue, light] = [[8, -22, 0.9], [4, -13, 0.5]]
  assert.deepEqual(sorted(inOrder([{ ...one[1], ink: blue }, { ...two[0], ink: light }, { ...two[1], ink: light }, { ...one[0], ink: blue }])).toSorted((x, y) => x[0] - y[0]), [[a, b], [c, d]])
  // Another pen: the back of a sheet whose front is missing stays alone.
  assert.deepEqual(sorted(inOrder([{ ...one[0], ink: blue }, { ...two[1], ink: light }])), [[a], [d]])

  // The year comes from the photo; the plan is read on the latest one.
  const plan = draftPlan([{ ...one[0], at: Date.parse('2023-10-01') }, { ...again, at: Date.parse('2023-11-01') }, { ...one[1], at: Date.parse('2023-10-01') }], habits, '2026-12-22')
  assert.deepEqual([plan.startedOn, plan.name, plan.dateDoubt], ['2023-09-24', '24/09/2023', 'Anno non indicato sul foglio.'])
  assert.equal(plan.days[0].items[0].strip.photo, f)
})

test('everything the reader looks for can be shown and corrected', () => {
  for (const { shape, notation } of SET_SHAPES) assert.ok(readNotation(notation) && target(readNotation(notation)), shape)
  const shapes = nameShapes([{ label: 'Pull down', name: 'Row machine' }, { label: 'Panca Scott', name: 'Curl panca Scott', text: 'POSES 800T' }])
  assert.equal(new Set(shapes.map((s) => s.shape)).size, shapes.length)
  assert.deepEqual(shapes.slice(0, 2).map((s) => [s.shape, s.label, s.name]), [['PULLDOWN', 'Pull down', 'Row machine'], ['POSES800T', 'Panca Scott', 'Curl panca Scott']])
})
