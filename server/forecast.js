import { exactMuscle } from './catalog.js'
import { bar, lostIn, total } from './suggest.js'
import { goal, plates, share, stepFor } from '../public/js/shared.js'

// How strong the owner is today on every exercise, and the weight it takes for some sets and repetitions. No AI:
//   1. every weight becomes a strength: Epley formula, plus what the technique costs;
//   2. the form of each period, of the whole and of each muscle, comes from the exercises it shares with the others;
//   3. the strength of today is an average of the past ones, moved to the form of today: recent ones count more;
//   4. from that, the weight for the repetitions asked, rounded to one that exists. Lighter after a pause, for some weeks.
// So an exercise left for months follows the ones done since then for the same muscle. The numbers below come from
// studies and were measured on the owner's sheets (2022-2026), guessing each one from those before it: see the README.

const DAY = 86_400_000
const MEMORY = 500 // days after which a weight counts a third
const PYRAMID = 1.5 // the lighter sets of a pyramid are lighter than the formula says, by this power
const CAREFUL = 0.15 // taken off an exercise never done
const REACH = 0.15 // never further than this from the last time
const KEPT = 28 // days without an exercise that leave its strength as it was
const BACK = 56 // days to be as strong as before a pause, or half of it when it was shorter
// How much lighter the weight is for the same repetitions, and the repetitions when the sheet does not say them.
const COST = { drop: 0.1, scalare: 0.2, es: 0.25, isomix: 0.25 }
const UNSAID = { scalare: 6 }
const SLOW = 0.1
const IN_TURN = 0.1
const HELD = 0.05 // for every second of isohold, up to five
// The same in every gym, while two machines are never alike.
const FREE = ['manubri', 'bilanciere']

const average = (list) => list.reduce((a, b) => a + b, 0) / list.length
const effort = (reps) => -Math.log(share(reps))
const cost = (item) => (COST[item.finish?.type] ?? 0) + (/\blent/i.test(item.notes ?? '') ? SLOW : 0) + (item.turn ? IN_TURN : 0) + HELD * Math.min(item.hold ?? 0, 5)

/** Repetitions of a set of the sheet: the middle of "6-8". */
export function asked(item, n = 0) {
  const reps = goal(item, n)
  return reps ? (reps.min + reps.max) / 2 : UNSAID[item.finish?.type] ?? 10
}

/** Every weight in an entry like the rows below: [{ kg, hard }], hard: ln of what its repetitions add. Empty without weights. */
function loads({ exercise, sets }) {
  const lifted = exercise.equipment === 'corpo' ? [] : sets.filter((s) => s.weight > 0 && !s.timed)
  return [...Map.groupBy(lifted, (s) => s.weight)].map(([kg, done]) => ({ kg, hard: effort(average(done.map((s) => s.reps))) }))
}
const heaviest = (row) => loads(row).reduce((a, b) => (b.kg > a.kg ? b : a))

/** ln of the strength shown in an entry like the rows below, the whole weight for one repetition: the best of its sets. null without weights. */
export function strengthOf(row) {
  const all = loads(row)
  return all.length ? Math.max(...all.map(({ kg, hard }) => Math.log(total(row.exercise, kg, row.perSide)) + hard)) + cost(row.item) : null
}

/** What a pause still takes off the strength at a moment, as ln. It is over by then, or it does not count. */
function rust({ startedOn, endedOn }, time) {
  const days = (Date.parse(endedOn) - Date.parse(startedOn)) / DAY
  const since = (time - Date.parse(endedOn)) / DAY
  return since < 0 ? 0 : -Math.log(1 - lostIn(days)) * Math.max(0, 1 - since / Math.min(BACK, days / 2))
}

/** Weighted average that a weight noted wrong hardly moves. list: [{ value, weight }] */
function steady(list, tolerance) {
  const mean = (trust) => {
    const weights = list.map((x) => x.weight * trust(x))
    return list.reduce((sum, x, n) => sum + x.value * weights[n], 0) / weights.reduce((a, b) => a + b, 0)
  }
  let middle = mean(() => 1)
  if (list.length > 2) for (let k = 0; k < 10; k++) { const from = middle; middle = mean((x) => 1 / Math.max(1, Math.abs(x.value - from) / tolerance)) }
  return middle
}

/**
 * How strong the owner was in every period next to the others: (muscle, period) => ln. The general form, and how far each
 * muscle was from it, judged from the exercises that come back. Every period leans on the ones beside it, and every
 * muscle on the general form: a few exercises do not make a trend.
 */
function formOf(known, periods) {
  const flat = () => new Map(periods.map((p) => [p, 0]))
  const general = flat()
  const muscles = new Map()
  const form = (muscle, p) => (general.get(p) ?? 0) + (muscles.get(muscle)?.get(p) ?? 0)
  const back = [...Map.groupBy(known, (r) => r.exercise.id).values()].filter((rows) => rows.some((r) => r.period !== rows[0].period))
  for (const [{ exercise }] of back) muscles.set(exercise.muscle, flat())
  const usual = back.map((rows) => rows.map((r) => r.strength).sort((a, b) => a - b)[rows.length >> 1])

  /** A line through what every period says, not far from the ones beside it. lean: how much it is held at zero. */
  const draw = (line, said, lean) => periods.forEach((p, n) => {
    const beside = [periods[n - 1], periods[n + 1]].filter((x) => x !== undefined)
    const { value, weight } = said.get(p) ?? { value: 0, weight: 0 }
    line.set(p, (value + 4 * beside.reduce((sum, x) => sum + line.get(x), 0)) / (weight + 4 * beside.length + lean || 1))
  })
  const say = (said, p, value, weight) => {
    const sum = said.get(p) ?? { value: 0, weight: 0 }
    said.set(p, { value: sum.value + value * weight, weight: sum.weight + weight })
  }
  for (let round = 0; round < 60; round++) {
    const all = new Map()
    const each = new Map([...muscles.keys()].map((m) => [m, new Map()]))
    back.forEach((rows, e) => {
      const { muscle } = rows[0].exercise
      const trust = rows.map((r) => 1 / Math.max(1, Math.abs(r.strength - form(muscle, r.period) - usual[e]) / 0.2))
      usual[e] = rows.reduce((sum, r, n) => sum + trust[n] * (r.strength - form(muscle, r.period)), 0) / trust.reduce((a, b) => a + b, 0)
      rows.forEach((r, n) => {
        say(all, r.period, r.strength - usual[e] - muscles.get(muscle).get(r.period), trust[n])
        say(each.get(muscle), r.period, r.strength - usual[e] - general.get(r.period), trust[n])
      })
    })
    draw(general, all, 0)
    for (const [muscle, line] of muscles) draw(line, each.get(muscle), 6)
  }
  return form
}

/**
 * rows: what was lifted, an entry for each exercise of each sheet or workout, oldest first:
 *   { exercise, period, date, perSide, label, plan, sets: [{ weight, reps, timed }], item }
 *   period: number of the sheet, in order of time; own: done on the very sheet the weights are for; item: how it was
 *   asked, with `turn` when alternated with another one.
 * day: when the sheet is from, if it is an old one; otherwise it comes after all the rows.
 * pauses: [{ startedOn, endedOn }]. In here every strength is the one without them: what they take off is put back at once, and taken
 * off again from what comes out.
 * A target is a plan item with its `exercise` and `perSide`.
 */
export function createForecast(rows, day = null, pauses = []) {
  /** since: of the pauses that were not over on that day. */
  const missing = (time, since = '') => Math.max(0, ...pauses.filter((p) => p.endedOn > since).map((p) => rust(p, time)))
  const gone = missing(day ? Date.parse(day) : Date.now())
  const known = rows.flatMap((r) => {
    const strength = strengthOf(r)
    const at = Date.parse(r.date)
    return strength === null ? [] : { ...r, at, hard: heaviest(r).hard, strength: strength + missing(at) }
  })
  const periods = [...new Set(known.map((r) => r.period))].sort((a, b) => a - b)
  const form = formOf(known, periods)
  const now = day ? Date.parse(day) : Math.max(...known.map((r) => r.at))
  const today = day ? known.reduce((a, b) => (Math.abs(b.at - now) < Math.abs(a.at - now) ? b : a), known[0])?.period : periods.at(-1)
  const before = Math.max(...known.filter((r) => !r.own).map((r) => r.period)) // the last sheet before this one
  const byExercise = Map.groupBy(known, (r) => r.exercise.id)
  const kept = (r) => r.at >= now - KEPT * DAY
  const recent = (r) => Math.exp(-Math.abs(r.at - now) / (MEMORY * DAY))

  /** ln of the strength on an exercise in a period: one for all the repetitions, so fewer of them never take less weight. */
  const strength = (past, period = today) => {
    const { muscle } = past[0].exercise
    return steady(past.map((r) => ({ value: r.strength + form(muscle, period) - form(muscle, r.period), weight: recent(r) })), 0.15)
  }
  /** The same, not too far from the last time; and never less, when that was on the sheet just finished or a few weeks ago. */
  const likely = (past, period, last) => Math.max(last.strength - (last.period >= before || kept(last) ? 0 : REACH), Math.min(last.strength + REACH, strength(past, period)))

  /** The strongest row of the last sheet with an exercise. */
  const latest = (past) => past.filter((r) => r.period === past.at(-1).period).reduce((a, b) => (b.strength > a.strength ? b : a))

  /** Smallest change of weight: finer than usual where it was already used so. Dumbbells are the ones there are. */
  function step(exercise, kg = 0) {
    const usual = stepFor(exercise.equipment, kg)
    if (exercise.equipment === 'manubri') return usual
    const used = (byExercise.get(exercise.id) ?? []).flatMap((r) => [...new Set(r.sets.map((s) => s.weight))])
    return [usual, 2.5, 1].find((s) => s <= usual && used.filter((w) => w % s === 0).length >= 0.75 * used.length) ?? usual
  }

  /** One weight for all the sets, or one each when their repetitions change. best: ln of the strength. */
  function weights(target, best) {
    const apart = target.scheme?.length
    const reps = apart ? target.scheme : [asked(target)]
    const hard = effort(Math.min(...reps))
    return reps.map((r) => {
      const load = Math.exp(best - cost(target) - hard - (apart ? PYRAMID * (effort(r) - hard) : 0))
      return plates(load, { bar: bar(target.exercise), perSide: target.perSide, step: (kg) => step(target.exercise, kg) })
    })
  }

  /**
   * For an exercise never done, a careful guess from those of the same muscle: { best, names }, or null. The most similar
   * ones count more: `names` are the first two, none when nothing has its movement.
   */
  function similar(exercise) {
    const near = [...byExercise.values()].flatMap((past) => {
      const other = past[0].exercise
      const close = !other.ratio || other.id === exercise.id ? 0 : other.pattern && other.pattern === exercise.pattern ? 4 : exactMuscle(other) === exactMuscle(exercise) ? 2 : other.muscle === exercise.muscle ? 1 : 0
      const alike = (other.equipment === exercise.equipment ? 2 : 1) * (FREE.includes(other.equipment) ? 2 : 1)
      return close ? { name: other.name, close, value: strength(past) - Math.log(other.ratio), weight: close * alike * recent(past.at(-1)) } : []
    })
    if (!exercise.ratio || !near.length) return null
    return { best: steady(near, 0.2) + Math.log(exercise.ratio) - CAREFUL - gone, names: near.filter((n) => n.close > 1).sort((a, b) => b.weight - a.weight).slice(0, 2).map((n) => n.name) }
  }

  return {
    step,
    weights,
    /** ln of what is missing today because of a pause; since: of one that came after that day. */
    gone: (since) => (since ? missing(Date.now(), since) : gone),
    /** Whether the exercise was noted by side the last time, or ever. */
    side: (exerciseId) => Boolean(byExercise.get(exerciseId)?.at(-1).perSide),
    bySide: (exerciseId) => Boolean(byExercise.get(exerciseId)?.some((r) => r.perSide)),

    /** ln of the total weight expected in the heaviest set of an entry like the rows, or null. */
    expected(entry) {
      const past = byExercise.get(entry.exercise.id)
      return past ? strength(past) - heaviest(entry).hard - cost(entry.item) - gone : null
    },

    /** For an exercise already done: { weights, best, last }, or null. best: ln of its strength today; last: the row of the last time. */
    start(target) {
      const past = byExercise.get(target.exercise.id)
      if (!past) return null
      const hard = effort(target.scheme?.length ? Math.min(...target.scheme) : asked(target))
      // Twice on the same sheet, heavy and light: the one with the closest repetitions.
      const last = past.filter((r) => r.period === past.at(-1).period).reduce((a, b) => (Math.abs(b.hard - hard) < Math.abs(a.hard - hard) ? b : a))
      const best = likely(past, today, last) - gone
      return { weights: weights(target, best), best, last }
    },

    similar,
    /** The weights for one never done: { weights, best, names }, or null. */
    guess(target) {
      const found = similar(target.exercise)
      return found && { weights: weights(target, found.best), ...found }
    },

    /**
     * The strength of today on an exercise already done: { best, last, others, points }, or null. best: ln; last: its last row.
     * When it was left while others went on, these tell how it changed: `points`, [{ date, strength }] one for each later
     * sheet, is empty otherwise; `others`: how many of its muscle were done since then.
     */
    today(exerciseId) {
      const past = byExercise.get(exerciseId)
      if (!past) return null
      const last = latest(past)
      const later = kept(last) ? [] : known.filter((r) => r.period > last.period)
      const points = [...Map.groupBy(later, (r) => r.period)].map(([p, rows]) => ({ date: rows.map((r) => r.date).sort().at(-1), strength: likely(past, p, last) }))
      return {
        best: likely(past, today, last) - gone,
        last,
        others: new Set(later.filter((r) => r.exercise.muscle === last.exercise.muscle).map((r) => r.exercise.id)).size,
        points: points.map((p, n) => ({ ...p, strength: p.strength - (n === points.length - 1 ? gone : missing(Date.parse(p.date))) })),
      }
    },
  }
}
