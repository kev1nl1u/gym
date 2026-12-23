// The shorthand trainers write for one exercise. Used on what is typed or corrected, and on what
// the reader of the photos returns (server/lexicon.js lists the forms it looks for).
//   4x6-8, 4x8/10    sets x repetitions          8-6-4-8, 6-4-2x2  repetitions of each set
//   3x8+8 sc. 30%    then 8 more, 30% lighter    3x8+ES+ES, 3xES   to exhaustion, once or more
//   2 a scalare      the weight goes down        4x6+6+6           the same, with the repetitions
//   3x6+1 set 21     three sets of 6, one of 21  3x isomix         a technique with its own repetitions
//   3x45", 3x30-60"  seconds                     12+20             a set of 12, one of 20
//   12-20            the same, or a range: the user can switch     10 x3 alt  in turn with the next one
//   3x10 iso 2"      isohold: every repetition is held in contraction for 2 seconds, after any of the others

const straight = (s) => s.replace(/[×✕]|(?<=\d\s*)\*(?=\s*\d)/g, 'x').replace(/[–—−]/g, '-').replace(/[“”″]|''|’’/g, '"').replace(/[’′]/g, "'")
const ES = '(?:es(?:aur\\w*)?|max|cedimento)(?![a-z])\\.?'
const NONE = { sets: null, repsMin: null, repsMax: null, scheme: null, timed: false, finish: null, hold: null }

const FORMS = [
  [/(\d)\s*(?:x|sets?|serie)?\s*(?:x\s*)?a?\s*scal[a-z]*\.?/i, (m) => ({ sets: Number(m[1]), finish: { type: 'scalare' } })],
  [/(\d{1,2})\s*(?:x|sets?|serie)?\s*(?:x\s*)?(?:sets?\s*)?isomix/i, (m) => ({ sets: Number(m[1]), finish: { type: 'isomix' } })],
  [new RegExp(`(\\d{1,2})\\s*(?:sets?|serie)?\\s*(?:x|a)\\s*${ES}`, 'i'), (m) => ({ sets: Number(m[1]), finish: { type: 'es', times: 1 } })],
  [/(\d{1,2}(?:\s*-\s*\d{1,2}){2,7})(?:\s*x\s*([2-5])(?!\s*(?:alt|\d)))?(?!\d)/i, (m) => {
    const reps = m[1].split('-').map(Number)
    // "6-4-2x2": the last one is done twice.
    return pyramid([...reps, ...Array(m[2] ? m[2] - 1 : 0).fill(reps.at(-1))])
  }],
  [/(\d{1,2})\s*(?:serie|sets?)?\s*(?:x|da|per|di)\s*(\d{1,3})(?:\s*[-/]\s*(\d{1,3}))?\s*("|s(?:ec[a-z]*)?(?![a-z])|min(?![a-z])|')?(?!\d|\s*(?:\/\s*\d\s*)?alt)/i, (m) => {
    const unit = m[4] ? (/^(min|')/i.test(m[4]) ? 60 : 1) : 0
    const [min, max] = [Number(m[2]), Number(m[3] ?? m[2])].map((n) => n * (unit || 1))
    return Number(m[1]) <= 15 && min > 0 && max >= min && max <= (unit ? 3600 : 100) && { sets: Number(m[1]), repsMin: min, repsMax: max, timed: unit > 0 }
  }],
]
const pyramid = (scheme) => (scheme.every((r) => r > 0 && r <= 100) ? { sets: scheme.length, scheme, repsMin: Math.min(...scheme), repsMax: Math.max(...scheme) } : null)

/** What goes on after the repetitions without putting the weight down: [changes, characters used]. */
function readFinish(after, found) {
  const drop = /^\s*\+\s*(\d{1,2})\s*(?:rip\.?\s*)?sc[a-z]*\.?\s*(?:del\s*)?(\d{2})\s*%?/i.exec(after)
  if (drop) return [{ finish: { type: 'drop', reps: Number(drop[1]), pct: Number(drop[2]) } }, drop[0].length]
  const twentyOne = /^\s*\+\s*(\d)\s*(?:sets?|serie|x)\s*(?:da\s*|di\s*)?(\d{1,2})(?!\d)/i.exec(after)
  if (twentyOne && found.repsMin === found.repsMax && !found.timed) {
    return [pyramid([...Array(found.sets).fill(found.repsMin), ...Array(Number(twentyOne[1])).fill(Number(twentyOne[2]))]), twentyOne[0].length]
  }
  const spent = new RegExp(`^(?:\\s*\\+\\s*${ES})+`, 'i').exec(after)
  if (spent) {
    const pauses = /^\s*(\d{1,3})\s*(?:"|s(?![a-z]))/.exec(after.slice(spent[0].length))
    return [{ finish: { type: 'es', times: spent[0].split('+').length - 1, ...(pauses && { pauses: [Number(pauses[1])] }) } }, spent[0].length + (pauses?.[0].length ?? 0)]
  }
  // "4x8 pausa 30" max pausa 20" max": the pause comes before the repetitions to exhaustion.
  const rests = new RegExp(`^(?:\\s*pausa\\s*\\d{1,3}\\s*(?:"|s(?![a-z]))?\\s*${ES})+`, 'i').exec(after)
  if (rests) return [{ finish: { type: 'es', times: rests[0].match(/pausa/gi).length, pauses: rests[0].match(/\d+/g).map(Number) } }, rests[0].length]
  const down = /^(?:\s*\+\s*\d{1,2}(?!\d|[.,]\d)){1,4}(?:\s*(?:a\s*)?scal[a-z]*(?:\s*peso)?)?/i.exec(after)
  if (down && !found.timed) return [{ finish: { type: 'scalare', reps: down[0].match(/\d+/g).map(Number) } }, down[0].length]
  return [null, 0]
}

// "iso 2"", "isohold 2 s"; not "iso 3x30"", which is a time. A number alone needs no unit: "iso 2".
const HOLD = /(?<![a-z])iso(?:[\s-]*hold|metri[a-z]*)?[\s.:]*(\d{1,2})(?:\s*(?:"|s(?:ec[a-z]*)?(?![a-z])\.?)|(?!\d|\s*x\s*\d+(?!\s*(?:\/\s*\d\s*)?alt)))/i
/** The line without its isohold, and how many seconds it is: ["3x10", 2]. */
function takeHold(line) {
  const m = HOLD.exec(line)
  return m && Number(m[1]) ? [line.replace(m[0], ' '), Number(m[1])] : [line, null]
}

/**
 * The first notation on a line: { before, after, sets, repsMin, repsMax, scheme, timed, finish, hold }, or null.
 * Without a number of sets ("15-20", "30\"") it has `lone`; `pair` when "12-20" can be read both ways;
 * `round`: how many times it is done in turn with its neighbours.
 */
export function readSets(text) {
  const line = straight(text)
  const [rest, hold] = takeHold(line)
  const found = hold && findSets(rest)
  // Without repetitions to hold, "iso 30"" is a time.
  return found && !found.timed ? { ...found, hold } : findSets(line)
}

function findSets(line) {
  for (const [form, read] of FORMS) {
    const m = new RegExp(`(?<![\\w.,/+-]|\\+\\s)${form.source}`, form.flags).exec(line)
    const found = m && read(m)
    if (!found) continue
    let after = line.slice(m.index + m[0].length)
    if (!found.finish && !found.scheme) {
      const [more, used] = readFinish(after, found)
      Object.assign(found, more)
      after = after.slice(used)
    }
    return turns({ ...NONE, ...found, before: line.slice(0, m.index), after })
  }
  return readLone(line)
}

/** "10 x3 alt": the sets of two or three exercises done in turn. */
function turns(found) {
  const m = /^\s*[)}\]]?\s*x\s*([2-5])(?:\s*\/\s*([2-5]))?\s*(?:alt[a-z]*\.?)/i.exec(found.after)
  if (!m || !(found.lone || found.scheme?.length === 2)) return found
  const { lone, pair, ...rest } = found
  return { ...rest, scheme: null, sets: Number(m[2] ?? m[1]), round: true, after: found.after.slice(m[0].length) }
}

function readLone(line) {
  const two = /(?<![\w.,/-])(\d{1,2})\s*([-/+])\s*(\d{1,2})\s*("|s(?![a-z]))?(?!\d|[.,]\d|\s*k)/i.exec(line)
  if (two) {
    const [a, b] = [Number(two[1]), Number(two[3])]
    const found = { ...NONE, before: line.slice(0, two.index), after: line.slice(two.index + two[0].length), repsMin: Math.min(a, b), repsMax: Math.max(a, b), timed: Boolean(two[4]) }
    if (a < 2 || b < 2) return null
    // "12+20" and "20-12" can only be one set for each number.
    if (!two[4] && (two[2] === '+' || b < a)) return turns({ ...found, sets: 2, scheme: [a, b] })
    return turns({ ...found, lone: true, ...(!two[4] && two[2] === '-' && { pair: [a, b] }) })
  }
  const one = /(?<![\w.,/-])(\d{1,3})\s*("|s(?![a-z])|rip[a-z]*\.?|reps?(?![a-z]))/i.exec(line) ?? /(?<![\w.,/-])(\d{1,2})(?=\s*[)}\]]?\s*x\s*[2-5](?:\s*\/\s*[2-5])?\s*alt)/i.exec(line)
  if (!one) {
    const spent = new RegExp(`^\\s*${ES}\\s*$`, 'i').exec(line)
    return spent && turns({ ...NONE, before: '', after: '', finish: { type: 'es', times: 1 }, lone: true })
  }
  if (Number(one[1]) < 1) return null
  const n = Number(one[1])
  return turns({ ...NONE, before: line.slice(0, one.index), after: line.slice(one.index + one[0].length), repsMin: n, repsMax: n, timed: /^["s]/i.test(one[2] ?? ''), lone: true })
}

/** One exercise's shorthand, typed by hand: the fields of a plan item, or null when it makes no sense. */
export function readNotation(text) {
  const line = straight(text).trim()
  // "12+20" and "12-10-8": one set for each number; "12-20 rip.": from 12 to 20, sets not said.
  const [rest, held] = takeHold(line)
  const list = /^\s*\d{1,2}(?:\s*[-+]\s*\d{1,2})+\s*$/.test(rest) && pyramid(rest.split(/[-+]/).map(Number))
  if (list) return { ...NONE, ...list, hold: held }
  const found = readSets(line)
  if (!found || found.before.trim() || !/^\s*(?:rip[a-z]*\.?)?\s*$/i.test(found.after)) return null
  const { sets, repsMin, repsMax, scheme, timed, finish, hold } = found
  return { sets, repsMin, repsMax, scheme, timed, finish, hold }
}
