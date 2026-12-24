import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePlan } from '../server/parse.js'
import { rankExercises } from '../server/names.js'
import { SET_SHAPES } from '../server/lexicon.js'
import { plain, sameName, sheetDay, target, twoNumbers } from '../public/js/shared.js'
import { readNotation } from '../public/js/notation.js'
import { CATALOG } from '../server/catalog.js'

const one = (line) => parsePlan(line).days[0]?.items[0]
const row = (i) => [i.name, target(i), i.weights.join(' ')]

test('typed plans', () => {
  const i = one('Panca piana 4x8 60 kg rec 90"')
  assert.deepEqual([...row(i), i.rest, i.check], ['Panca piana', '4 × 8', '60', 90, false])
  const r = one('Push down 3 x 12-15 rec 1\'30"')
  assert.deepEqual([...row(r), r.rest], ['Push down', '3 × 12-15', '', 90])
  assert.equal(one("Squat 5x5 80 kg rec 2'").rest, 120)
  assert.equal(target(one('Leg press 4 serie da 10')), '4 × 10')
  assert.equal(one('1) Leg curl 3x12').name, 'Leg curl')
  assert.deepEqual(row(one('4x10 Lat machine')), ['Lat machine', '4 × 10', ''])
  assert.equal(target(one('Trazioni 3xmax')), '3 × ES')
  for (const line of ['Panca piana 4x8x60', 'Panca piana 4x8 @60', 'Panca piana 4x8 x 60kg']) assert.deepEqual(row(one(line)), ['Panca piana', '4 × 8', '60'], line)
  assert.equal(target(one('Squat 10x3')), '10 × 3')
  const plank = one('Plank 3x45"')
  assert.deepEqual([target(plank), plank.timed, plank.rest], ['3 × 45 s', true, null])
})

test('days', () => {
  const p = parsePlan('GIORNO A - Petto\nPanca 4x8\nGiorno B - Gambe\nSquat 5x5\nLunedì\nLat machine 3x10\nGambe e glutei\nHip thrust 4x8')
  assert.deepEqual(p.days.map((d) => [d.name, d.items.length]), [['Giorno A - Petto', 1], ['Giorno B - Gambe', 1], ['Lunedì', 1], ['Gambe e glutei', 1]])
  const abs = parsePlan('ADDOME A SIT UP CON PESO 3x12\nADDOME B. LEG RAISES 3x12\nA: PANCA SCOTT 4x6-8')
  assert.deepEqual(abs.days.map((d) => [d.name, d.items[0].name]), [['Addome A', 'Sit up'], ['Addome B', 'Sollevamento gambe'], ['Giorno A', 'Curl panca Scott']])
})

test('unknown text is reported, unknown exercises are kept', () => {
  const p = parsePlan('Scheda di Mario\nZzyzx kkwq 3x10')
  assert.deepEqual(p.unread, [{ text: 'Scheda di Mario' }])
  assert.deepEqual([p.days[0].items[0].name, p.days[0].items[0].check], ['Zzyzx kkwq', true])
})

test('variants stay distinct', () => {
  for (const [text, name] of [
    ['Panca inclinata manubri', 'Panca inclinata manubri'], ['Panca inclinata', 'Panca inclinata'], ['Pancia piaua', 'Panca piana'], ['Leg curl', 'Leg curl'],
    ['Trazioni', 'Trazioni'], ['Traz. mento', 'Tirate al mento'], ['Alz lat', 'Alzate laterali'], ['Crunch inverso', 'Crunch inverso'],
  ]) assert.equal(rankExercises(text)[0].name, name)
})

test('shorthand typed in the app', () => {
  for (const [text, shown] of [
    ['4x8', '4 × 8'], ['4 x 6-8', '4 × 6-8'], ['8-6-4-8', '8-6-4-8'], ['12-10-8', '12-10-8'], ['3x8+8 sc 30%', '3 × 8 + 8 sc. 30%'], ['3x8 + ES + ES', '3 × 8 + ES + ES'],
    ['12+20', '12 + 20'], ['12-20', '12 + 20'], ['20-12', '20 + 12'], ['12-20 rip.', '12-20 rip.'], ['3x12-20', '3 × 12-20'], ['12 + 20', '12 + 20'], ['3xES', '3 × ES'], ['2 a scalare', '2 a scalare'], ['2 set a scalare', '2 a scalare'], ['3x45"', '3 × 45 s'], ['3x45 s', '3 × 45 s'], ['3 × 8 + 8 sc. 30%', '3 × 8 + 8 sc. 30%'], ['10x3', '10 × 3'],
    ['3x10 iso 2"', '3 × 10 isohold 2"'], ['3x10 iso 2', '3 × 10 isohold 2"'], ['3 × 10 isohold 2"', '3 × 10 isohold 2"'], ['6-6-8-10 ISO 2 sec', '6-6-8-10 isohold 2"'], ['12+20 iso 2"', '12 + 20 isohold 2"'],
    ['3x8 iso 3" + ES', '3 × 8 + ES isohold 3"'], ['3x isomix', '3 × isomix'],
  ]) assert.equal(readNotation(text) && target(readNotation(text)), shown, text)
  for (const text of ['', 'ciao', '8', 'panca 4x8', '3x10 iso', 'iso 30"']) assert.equal(readNotation(text), null, text)
})

test('isohold: repetitions held in contraction', () => {
  const held = (line) => { const i = one(line); return [i.label, target(i), i.hold, i.weights.join(' '), i.notes] }
  assert.deepEqual(held('PECK 3x10 ISO 2" 40'), ['Peck', '3 × 10 isohold 2"', 2, '40', ''])
  assert.deepEqual(held('LEG EXTENSION 3x10 iso 2" x 40 kg'), ['Leg extension', '3 × 10 isohold 2"', 2, '40', ''])
  assert.deepEqual(held('CALF MONOPODALICO 10 ISO 2" x3 alt'), ['Calf monopodalico', '3 × 10 isohold 2"', 2, '', ''])
  // Another technique, and a time.
  assert.deepEqual(held('PECK 4x isomix'), ['Peck', '4 × isomix', null, '', ''])
  assert.deepEqual(held('PLANK ISO 3x30"').slice(1, 3), ['3 × 30 s', null])
})

test('date of a sheet, also without the year', () => {
  const today = '2026-12-21'
  assert.equal(sheetDay({ day: 9, month: 4, year: 2022 }, today), '2022-04-09')
  assert.equal(sheetDay(null, today), today)
  // Loaded in order from the oldest, a missing year follows the previous sheet.
  assert.equal(sheetDay({ day: 24, month: 9, year: null }, today, '2022-04-09'), '2022-09-24')
  assert.equal(sheetDay({ day: 10, month: 1, year: null }, today, '2022-09-24'), '2023-01-10')
  assert.equal(sheetDay({ day: 24, month: 9, year: null }, today, '2026-04-09'), '2026-09-24')
  // Nothing before, or no room after the last one: the most recent such day.
  assert.equal(sheetDay({ day: 24, month: 9, year: null }, today), '2026-09-24')
  assert.equal(sheetDay({ day: 31, month: 12, year: null }, today), '2025-12-31')
  assert.equal(sheetDay({ day: 10, month: 2, year: null }, today, '2026-09-24'), '2026-02-10')
})

test('"12-20": two sets when it stands alone, a range when sets are given or a brace is there', () => {
  assert.deepEqual(row(one('LEG EXTENSION 12-20 40 30')), ['Leg extension', '12 + 20', '40 30'])
  assert.deepEqual(row(one('LEG EXTENSION 12-20 40')), ['Leg extension', '12 + 20', '40 40'])
  assert.deepEqual(row(one('LEG EXTENSION 12+20 40 30')), ['Leg extension', '12 + 20', '40 30'])
  assert.deepEqual(row(one('LEG EXTENSION 20-12 30 40')), ['Leg extension', '20 + 12', '30 40'])
  assert.deepEqual(row(one('LEG EXTENSION 8-12')), ['Leg extension', '8 + 12', ''])
  assert.deepEqual(row(one('LEG EXTENSION 3x12-20 40')), ['Leg extension', '3 × 12-20', '40'])
  assert.equal(one('LEG EXTENSION 12-20 40 30').check, true)

  // Several of them in a row are not exercises to alternate.
  const list = parsePlan('CHEST PRESS 12-20 30\nLAT MACHINE 12-20 40\nLEG PRESS 12-20 90').days[0].items
  assert.deepEqual(list.map((i) => [target(i), i.linked]), [['12 + 20', false], ['12 + 20', false], ['12 + 20', false]])
  // With a brace they are.
  assert.deepEqual(parsePlan('CRUNCH 15-20 x3 alt\nCROSS 15-20').days[0].items.map((i) => [i.name, target(i), i.linked, i.check]), [['Crunch', '3 × 15-20', true, false], ['Crunch incrociato', '3 × 15-20', false, false]])

  // Both readings can be chosen in the app.
  assert.deepEqual(twoNumbers({ scheme: [12, 20], sets: 2 }), [12, 20])
  assert.deepEqual(twoNumbers({ scheme: null, sets: 3, repsMin: 12, repsMax: 20 }), [12, 20])
  for (const other of [{ scheme: [20, 12] }, { scheme: [8, 6, 4, 8] }, { scheme: null, repsMin: 8, repsMax: 8 }, { scheme: null, repsMin: 30, repsMax: 45, timed: true }]) assert.equal(twoNumbers(other), null)
})

test('names as the trainer writes them, with the standard exercise behind', () => {
  const names = (line) => { const i = one(line); return [i.label, i.name] }
  for (const [line, label, name] of [
    ['PULL DOWN 4x8', 'Pull down', 'Pull down'],
    ['LAT MACH FR 4x8', 'Lat mach fr', 'Lat machine'],
    ['PANCA SCOTT 4x6-8', 'Panca Scott', 'Curl panca Scott'],
    ['P. INCL M.P. 8-6-4-8', 'P. incl M.P.', 'Panca inclinata multipower'],
    ['T. ROW 3x8', 'T. row', 'T-bar row'],
    ['Panca piana 4x8', 'Panca piana', 'Panca piana'],
    // Read well but not in the list as it is: the words of the sheet stay.
    ['LAT MACHINE PR STRETTA 4x8', 'Lat machine pr stretta', 'Lat machine'],
    ['POWER SMITH 45° 3x10', 'Power smith 45°', 'Panca inclinata multipower'],
    // Typing mistakes: the exercise is found anyway.
    ['HACH SQUAT 4x8', 'Hach squat', 'Hack squat'],
    ['LEG CORL SEDUTO 3x8', 'Leg corl seduto', 'Leg curl seduto'],
    // One letter away, or one word more: another exercise.
    ['TRIC CORDA CAVO 4x6', 'Tric corda cavo', 'Push down'],
    ['BIC CORDA CAVO 3x6', 'Bic corda cavo', 'Curl corda cavo'],
    ['BIC. CONC CAVO 4x10', 'Bic. conc cavo', 'Curl concentrato al cavo'],
    ['BIC. CONC CAVO DIETRO 3x8', 'Bic. conc cavo dietro', 'Curl cavo dietro'],
    ['TRAZ SB 3x8', 'Traz sb', 'Trazioni'],
    ['TRAZ SB PR INV 3x8', 'Traz sb pr inv', 'Trazioni presa inversa'],
    ['TRAZY BAR FR. 3x10', 'Trazy bar fr', 'Lat machine'],
    ['PARALL 2x ESAUR', 'Parall', 'Dip'],
    ['TRIC PARALL 3x6', 'Tric parall', 'Dip tricipiti'],
    ['STACCO G. TESE 3x12', 'Stacco g. tese', 'Stacco gambe tese'],
    ['REM. BIL PR. INV. 3x8', 'Rem. bil pr. inv', 'Rematore bilanciere presa inversa'],
    ['BELT SQ. 3x6', 'Belt sq', 'Belt squat'],
  ]) assert.deepEqual(names(line), [label, name], line)
  // A name means what it meant on the owner's sheets.
  assert.equal(parsePlan('Pull down 10-8-8-6', [{ name: 'Row machine', label: 'Pull down' }]).days[0].items[0].name, 'Row machine')
})

test('two names are shown only when the second one adds something', () => {
  for (const [a, b] of [['Planck', 'Plank'], ['Dips', 'Dip'], ['Crunches', 'Crunch'], ['Croci cavi', 'Croci ai cavi'], ['Rematore manubri', 'Rematore manubrio'],
    ['Stacchi rumeni', 'Stacco rumeno'], ['Leg extention', 'Leg extension'], ['Pushdown', 'Push down'], ['Mountain climb', 'Mountain climber']]) assert.ok(sameName(a, b), `${a} = ${b}`)
  for (const [a, b] of [['Pull down', 'Lat machine'], ['Lat machine fr', 'Lat machine'], ['French press EZ', 'French press'], ['Leg press 45', 'Leg press'],
    ['Tirate al petto', 'Tirate al mento'], ['Back squat', 'Hack squat'], ['Curl bilanciere', 'Curl bilanciere EZ'], ['Push up', 'Pull up'], ['Panca M.P.', 'Panca multipower']]) assert.ok(!sameName(a, b), `${a} / ${b}`)
  // Never two different exercises of the list, nor one way of writing two of them.
  for (const [n, a] of CATALOG.entries()) for (const b of CATALOG.slice(n + 1)) assert.ok(!sameName(a.name, b.name), `${a.name} / ${b.name}`)
  const ways = new Map()
  for (const { name, aliases } of CATALOG) for (const way of [name, ...aliases].map(plain)) {
    assert.ok(way && (ways.get(way) ?? name) === name, `“${way}”: ${ways.get(way)} / ${name}`)
    ways.set(way, name)
  }
  // Suggested names use the standard spelling, not a misspelled one.
  assert.equal(rankExercises('PLANCK')[0].label, 'Plank')
  // Read well but matched to the wrong exercise: choosing another one keeps what the trainer wrote.
  const [item] = parsePlan('CROCI BULGARI 3x10').days[0].items
  assert.ok(item.guesses.length > 1)
  assert.deepEqual([...new Set([item, ...item.guesses].map((g) => g.label))], ['Croci bulgari'])
})
