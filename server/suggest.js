import { goal, stepFor, target as shown } from '../public/js/shared.js'

// Weight suggestion, no AI. On a sheet just started: forecast.js. From its first workout on, "double progression":
// add reps up to the top of the range, then add weight.

const RESERVE = 2 // reps left in the tank when estimating a weight from a 1RM
const SPARE = 1.06 // strength left to who completes every set: the first ones could have gone on
const LEVEL = { principiante: 0.48, intermedio: 0.87, avanzato: 1.13 } // next to the ratios of the catalogue
const DAY = 86_400_000
const GUESS = 'Prima volta: stima prudente.'
const AGAIN = 'Ripresa graduale dopo la pausa.'

/** How much lighter to start again after some days without training: a tenth after a month, a fifth after three. */
export const lostIn = (days) => (days > 90 ? 0.2 : days > 28 ? 0.1 : 0)

export const oneRepMax = (weight, reps) => (reps <= 1 ? weight : weight * (1 + Math.min(reps, 20) / 30))
const weightFor = (max, reps) => max / (1 + Math.min(reps + RESERVE, 20) / 30)

// Weights noted per side are compared with the others as a total. A curl bar weighs about 10 kg.
export const bar = (exercise) => (exercise.equipment !== 'bilanciere' ? 0 : /EZ|French|Scott/.test(exercise.base ?? exercise.name) ? 10 : 20)
export const total = (exercise, kg, perSide) => (perSide ? 2 * kg + bar(exercise) : kg)
export const noted = (exercise, kg, perSide) => (perSide ? Math.max(0, (kg - bar(exercise)) / 2) : kg)
/** The same load written the other way. */
export const rewrite = (exercise, kg, from, to) => (Boolean(from) === Boolean(to) || !kg ? kg : Math.round(noted(exercise, total(exercise, kg, from), to) * 100) / 100)

const kg = (n) => `${String(Math.round(n * 100) / 100).replace('.', ',')} kg`
const daysSince = (date, now) => Math.floor((now - new Date(date)) / DAY)
const average = (list) => list.reduce((a, b) => a + b, 0) / list.length

/**
 * How an exercise went, in the words of that day even when it is noted in another way now: "35-35-40 kg/lato, 8-8-6" as on
 * its sheet, "60 kg × 8, 8, 7" in a workout.
 */
export function said({ plan, item, sets, perSide }) {
  const all = sets.map((s) => String(s.weight).replace('.', ','))
  const same = new Set(all).size === 1
  const unit = `kg${perSide ? '/lato' : ''}`
  if (plan && item) return `${(same ? all.slice(0, 1) : all).join('-')} ${unit}${shown(item) ? `, ${shown(item)}` : ''}`
  if (!same) return sets.map((s, n) => `${all[n]} × ${s.reps}`).join(', ')
  return `${sets[0].weight ? `${all[0]} ${unit} × ` : ''}${sets.map((s) => s.reps).join(', ')}`
}

/**
 * target:  { exercise, sets, repsMin, repsMax, scheme, timed, weights, perSide } from the plan
 * session: last sets of this exercise { date, sets: [{ weight, reps }], perSide, plan }, or null;
 *          `plan` is the name of an old sheet, when only its weights are known
 * followed: whether it was done on this same sheet, and goes on from there
 * forecast: what was lifted so far, see forecast.js
 * person:  { mass, sex, level }
 * writtenAt: day of the weights in the plan; they count until the first session after it
 *
 * Returns { weights, basis, reason }: one weight per set, or a single one for all. The reason says what changes from one
 * workout to the next, or that it is a guess; where a first weight comes from is left out, asked by the owner.
 */
export function suggest({ target, session: past, followed = true, forecast = null, person = {}, writtenAt = null, now = Date.now() }) {
  const { exercise, perSide } = target
  const session = past && { ...past, sets: past.sets.map((s) => ({ ...s, weight: rewrite(exercise, s.weight, past.perSide, perSide) })) }
  const step = (w) => forecast?.step(exercise, w) ?? stepFor(exercise.equipment, w)
  const round = (w) => Math.max(step(w), Math.floor(w / step(w) + 1e-6) * step(w))
  // Equal sets with a weight each are like a pyramid.
  const apart = target.scheme?.length ?? (target.weights?.length > 1 ? target.weights.length : 0)
  const goals = Array.from({ length: apart || 1 }, (_, n) => goal(target, n) ?? { min: 8, max: 12 })
  const each = (max) => goals.map((g) => round(weightFor(max, g.max)))
  // Of the whole load, bar included: 2,5 kg more by side are little on a bench press, a lot on a curl.
  const strength = (w, reps) => oneRepMax(total(exercise, w, perSide), reps)
  /** Repetitions to do with a weight before the next one: enough for the fewest asked with that. */
  const toGoUp = (w, fewest) => Math.ceil(30 * (strength(w + step(w), fewest) / (SPARE * total(exercise, w, perSide)) - 1) - 1e-6)
  const written = target.weights?.length ? target.weights : null
  const before = 'Ultima volta:'

  if (target.timed) {
    const best = session ? Math.max(...session.sets.map((s) => s.weight)) : written?.[0] ?? 0
    return { weights: [best], basis: 'tempo', reason: session && followed ? `${before} ${session.sets.map((s) => s.reps).join(', ')} s. Obiettivo: durata maggiore.` : '' }
  }
  if (written && (!session || !followed || (writtenAt && session.date.slice(0, 10) < writtenAt))) {
    const cut = Math.exp(-(forecast?.gone(writtenAt) ?? 0))
    return cut < 1 ? { weights: written.map((w) => round(w * cut)), basis: 'ripresa', reason: AGAIN } : { weights: written, basis: 'scheda', reason: '' }
  }
  const start = followed && session ? null : forecast?.start(target)
  if (start) return { weights: start.weights, basis: 'storico', reason: forecast.gone() ? AGAIN : '' }
  if (session?.sets.length) {
    const next = apart ? fromPyramid() : fromSession()
    return followed ? next : { ...next, reason: '' }
  }
  if (exercise.equipment === 'corpo') return { weights: [0], basis: 'corpo', reason: 'Corpo libero. Zavorra solo oltre le ripetizioni previste.' }
  const guess = forecast?.guess(target)
  if (guess) return { weights: guess.weights, basis: 'simili', reason: GUESS }
  return fromMass()

  /** After a long break start lighter, also when nobody has noted it. */
  function pause() {
    const ago = daysSince(session.date, now)
    return followed && lostIn(ago) ? { ago, cut: 1 - lostIn(ago) } : null
  }
  function bestMax() {
    return Math.max(...session.sets.map((s) => oneRepMax(s.weight, s.reps)))
  }

  function fromSession() {
    const [{ min, max }] = goals
    const top = Math.max(...session.sets.map((s) => s.weight))
    const work = session.sets.filter((s) => s.weight === top)
    const reps = work.map((s) => s.reps)
    const last = said(past)
    if (top === 0) {
      return Math.min(...reps) >= max && exercise.equipment === 'corpo'
        ? { weights: [step(0)], basis: 'progressione', reason: `${before} ${last}. Completato: zavorra da ${kg(step(0))}.` }
        : { weights: [0], basis: 'progressione', reason: `${before} ${last}. Obiettivo: una ripetizione in più.` }
    }
    const mixed = work.length < session.sets.length
    const done = average(reps)
    const stop = pause()
    // Very different repetitions from the ones asked: convert through the 1RM.
    const [many, few] = [done > max + 3, done < min - (mixed ? 1 : 3)]
    const converted = round(weightFor(bestMax(), max))
    if (stop) return { weights: [round((many || few ? weightFor(bestMax(), max) : top) * stop.cut)], basis: 'ripresa', reason: `${before} ${last}, ${stop.ago} giorni fa. Ripresa graduale.` }
    const adapted = { weights: [converted], basis: 'conversione', reason: `${before} ${last}. Adattato a ${min === max ? max : `${min}-${max}`} ripetizioni.` }
    if (few) return adapted
    // Every set at this weight and complete; or at least half of them, when the others were not done at all.
    if (Math.min(...reps) >= max && (work.length >= (target.sets ?? 1) || (!mixed && work.length >= target.sets / 2))) {
      const up = upFrom([top], top, done, min, last)
      return many && converted > up.weights[0] ? adapted : up
    }
    if (many) return adapted
    if (done < min - 1) {
      // The closest weight that allows them: with big steps it can be the same.
      const less = noted(exercise, strength(top, done) / (1 + min / 30), perSide)
      const lower = Math.max(step(less), Math.round(less / step(less)) * step(less))
      if (lower < top) return { weights: [lower], basis: 'progressione', reason: `${before} ${last}. Sotto obiettivo: peso ridotto.` }
    }
    return { weights: [top], basis: 'progressione', reason: `${before} ${last}. Stesso peso, più ripetizioni.` }
  }

  /**
   * After every set was completed: one step more, if the strength shown is enough for it. Otherwise it would be up one day
   * and down the next, as from 20 to 25 kg: first some more repetitions. top, reps, fewest: about the heaviest set.
   */
  function upFrom(weights, top, reps, fewest, last) {
    const needed = toGoUp(top, fewest)
    return reps >= needed
      ? { weights: weights.map((w) => w + step(w)), basis: 'progressione', reason: `${before} ${last}. Completato: ${weights.length > 1 ? 'aumento su ogni serie' : `+${kg(step(top))}`}.` }
      : { weights, basis: 'progressione', reason: `${before} ${last}. Completato. Per ${kg(top + step(top))} servono ${needed} ripetizioni${weights.length > 1 ? ' nella serie più pesante' : ''}.` }
  }

  function fromPyramid() {
    const { sets } = session
    const last = said(past)
    const alike = sets.length >= goals.length / 2 && sets.every((s, n) => !goals[n] || (s.reps >= goals[n].min - 2 && s.reps <= goals[n].max + 2))
    const stop = pause()
    if (!alike) return { weights: each(bestMax() * (stop?.cut ?? 1)), basis: 'conversione', reason: `${before} ${last}. Adattato a ogni serie.` }
    // A set never reached last time takes the weight of one with the same repetitions, or the last done.
    const base = goals.map((g, n) => (sets[n] ?? sets[goals.findIndex((x, k) => sets[k] && x.max === g.max)] ?? sets.at(-1)).weight)
    if (stop) return { weights: base.map((w) => round(w * stop.cut)), basis: 'ripresa', reason: `${before} ${last}, ${stop.ago} giorni fa. Ripresa graduale.` }
    const complete = sets.length >= goals.length && goals.every((g, n) => sets[n].reps >= g.max)
    if (!complete) return { weights: base, basis: 'progressione', reason: `${before} ${last}. Stessi pesi, serie da completare.` }
    const heavy = base.indexOf(Math.max(...base))
    return upFrom(base, base[heavy], sets[heavy].reps, goals[heavy].min, last)
  }

  function fromMass() {
    if (!exercise.ratio) return { weights: [], basis: 'nessuna', reason: 'Prima volta: inizia con un peso leggero.' }
    if (!person.mass) return { weights: [], basis: 'nessuna', reason: 'Prima volta: inserisci la massa corporea nel profilo per una stima.' }
    const max = person.mass * exercise.ratio * (LEVEL[person.level] ?? LEVEL.principiante) * (person.sex === 'f' ? 0.65 : 1)
    return { weights: each(noted(exercise, max * 0.85, perSide)), basis: 'massa', reason: GUESS }
  }
}
