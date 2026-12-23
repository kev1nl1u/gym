import { nice, rankExercises, similarity } from './names.js'
import { nameUntitled, pairUp, readDate, lighterWeights, startingWeights } from './plan.js'
import { readSets } from '../public/js/notation.js'
import { plain } from '../public/js/shared.js'

// Turns a plan typed or pasted as text into days and exercises. Photos go through compose.js.

const tidy = (s) => s.replace(/^[\s\-–•*.,:;)(\]\[|"”]+|[\s\-–•*.,:;(\[|"”]+$/g, '').replace(/\s+/g, ' ')
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

const DAY_WORDS = /^(giorno|day|allenamento|seduta|workout|sessione|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)\b/
const MUSCLE_WORDS = new Set(('petto dorso dorsali schiena gambe spalle bicipiti tricipiti braccia addome addominali glutei femorali quadricipiti '
  + 'polpacci cardio core push pull legs upper lower full body riscaldamento parte alta bassa e').split(' '))

/** A day at the start of a line ("A) Panca 4x8", "Addome B: ...") or alone on it: { name, rest } or null. */
function readDay(line, last) {
  const expected = last && /^Giorno [A-G]$/.test(last) ? String.fromCharCode(last.charCodeAt(7) + 1) : 'A'
  const letter = /^\s*([A-H])\s*([).:;])\s*(.*)$/.exec(line)
  // "D." could also be the initial of a name: only the letter that comes next counts.
  if (letter && (letter[2] !== '.' || letter[1] === expected || !letter[3])) return { name: `Giorno ${letter[1]}`, rest: letter[3] }
  if (/^\s*[A-H]\s*$/.test(line)) return { name: `Giorno ${line.trim()}`, rest: '' }
  const abs = /^\s*addom(?:e|inali)\b(?:\s+([A-D])\b)?[\s.:;)-]*(.*)$/i.exec(line)
  // "Addome al cavo 4x30" is an exercise.
  if (abs && !/^a[li]\b/i.test(abs[2])) return { name: `Addome${abs[1] ? ` ${abs[1].toUpperCase()}` : ''}`, rest: abs[2] }
  if (readSets(line)) return null
  const words = plain(line).split(' ').filter(Boolean)
  if (!words.length || words.length > 8 || !(DAY_WORDS.test(words.join(' ')) || words.every((w) => MUSCLE_WORDS.has(w) || /^[a-f1-7]$/.test(w)))) return null
  return { name: capital(tidy(line).replace(/^\S+/, (w) => w.toLowerCase())).slice(0, 60), rest: '' }
}

/** Rest time in seconds, removed from the text: "rec 90", "rec 1'30\"", "2'". */
function takeRest(text) {
  const label = '(?:\\b(?:recupero|recup|rec|riposo|pausa|rest)\\b[.:\\s-]*)'
  for (const [re, seconds] of [
    [new RegExp(`${label}?(\\d{1,2})\\s*['’′]\\s*(\\d{1,2})\\s*(?:["”″]|'')?`, 'i'), (m) => m[1] * 60 + Number(m[2])],
    [new RegExp(`${label}?(\\d{2,3})\\s*(?:["”″]|''|sec(?:ondi)?\\b|s\\b)`, 'i'), (m) => Number(m[1])],
    [new RegExp(`${label}?(\\d)\\s*(?:['’′]|min(?:uti)?\\b)`, 'i'), (m) => m[1] * 60],
    [new RegExp(`${label}(\\d{1,3})\\b`, 'i'), (m) => (m[1] <= 5 ? m[1] * 60 : Number(m[1]))],
  ]) {
    const m = re.exec(text)
    if (m && seconds(m) >= 10 && seconds(m) <= 900) return [seconds(m), text.replace(m[0], ' ')]
  }
  return [null, text]
}

/** Weights after the repetitions, and any other word as a note. */
function readWeights(text) {
  const perSide = /x\s*(?:p\b|lato\b|braccio\b)|per lato/i.test(text)
  const s = text.replace(/x\s*(?:p\b|lato\b|braccio\b)|per lato/gi, ' ')
    // "7+7": one dumbbell in each hand.
    .replace(/(\d{1,2}(?:[.,]\d)?)\s*\+\s*\1(?!\d)/g, '$1')
  const list = (s.match(/\d+(?:[.,]\d{1,2})?/g) ?? []).map((n) => Number(n.replace(',', '.'))).filter((kg) => kg > 0 && kg <= 500)
  const words = [...(/(?<![\p{L}\d])L(?![\p{L}\d])/u.test(s) ? ['lento'] : []), ...(s.match(/\p{L}{4,}/gu) ?? [])].join(' ').toLowerCase()
  return { list, perSide, words }
}

/** `extra`: the names on the owner's sheets, see rankExercises. Returns { date, days, unread }. */
export function parsePlan(source, extra = []) {
  const days = []
  const unread = []
  let day = null
  let date = null
  const open = (name) => {
    // The back of the sheet can repeat the day it continues.
    day = days.find((d) => d.name === name && !d.untitled)
    if (!day) days.push(day = { name, items: [] })
  }

  for (const original of source.split(/\r?\n/)) {
    const line = original.trim()
    if (!line || /\b(?:cog)?nome\b/i.test(line)) continue
    const when = !days.length && readDate(line)
    if (when) { date ??= when; continue }
    // Drop list numbering ("1)", "2. ", "- ") but not "4 x 10".
    let body = line.replace(/^(?:\d{1,2}\s*[).]|[-•])\s*(?=\D)/, '')
    const mark = readDay(body, days.filter((d) => /^Giorno [A-H]$/.test(d.name)).at(-1)?.name)
    if (mark) {
      open(mark.name)
      body = mark.rest
      if (!body) continue
    }
    const found = readSets(body)
    let label = found ? found.before : body
    // "4x8x60", "4x8 @ 60": the third number is the weight.
    let after = (found?.after ?? '').replace(/^\s*[x×*@]\s*(?=\d)/, ' ')
    let rest
    ;[rest, after] = takeRest(after)
    if (rest === null && !found) [rest, label] = takeRest(label)
    // "4x10 Squat": the name follows the numbers.
    if (!/\p{L}{2}/u.test(label) && /\p{L}{3}/u.test(after)) [label, after] = [after, '']
    label = tidy(label)
    const ranked = /\p{L}{2}/u.test(label) ? rankExercises(label, extra) : []
    if (!ranked.length || (!found && ranked[0].score < 0.6)) { unread.push({ text: line }); continue }

    const [match] = ranked
    const known = match.score >= 0.6
    const weights = readWeights(after)
    const { sets = null, repsMin = null, repsMax = null, scheme = null, timed = false, finish = null, hold = null, lone, pair, round } = found ?? {}
    if (!day) {
      open('Giorno A')
      day.untitled = true
    }
    day.items.push({
      label: nice(label).slice(0, 80),
      name: known ? match.name : nice(label).slice(0, 80),
      sets, repsMin, repsMax, scheme, timed, finish, hold, rest,
      weights: weights.list,
      perSide: weights.perSide,
      linked: false,
      notes: weights.words.slice(0, 200),
      // Not recognised at all: the name has to be confirmed or chosen.
      unknown: !known,
      read: label, proposed: known ? match.name : null,
      check: match.score < 0.86 || !found,
      checkSets: !found,
      guesses: match.score < 0.86 ? ranked.slice(0, 5).filter((r) => r.score > 0.3).map((r) => ({ label: nice(label), name: r.name })) : [],
      lone: Boolean(lone), pair, round: Boolean(round),
    })
  }
  for (const { items } of days) {
    pairUp(items)
    for (const item of items) Object.assign(item, { drops: lighterWeights(item, item.weights), weights: startingWeights(item, item.weights) })
  }
  return { date, days: nameUntitled(days), unread }
}
