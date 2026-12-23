import { bar, total } from './suggest.js'

// "35" after a "70" is hardly half the strength: more likely it is the plates of one side, and "per lato" was forgotten.

/**
 * True when weights noted without "per lato" make more sense as the ones of a side, next to what the owner lifts in that
 * period. entry: { exercise, item, sets: [{ weight, reps }] }, like the rows of forecast.js.
 */
export function likelySide(entry, forecast) {
  const { exercise, sets } = entry
  const top = Math.max(0, ...sets.map((s) => s.weight))
  if (!top) return false
  // Less than the empty bar: it can only be what was loaded on it.
  if (top < bar(exercise)) return true
  const expected = forecast.expected(entry)
  if (expected === null) return false
  // Dumbbells and cables have a side only for who has already noted one.
  const usual = forecast.bySide(exercise.id)
  if (!usual && !['bilanciere', 'macchina'].includes(exercise.equipment)) return false
  const off = (perSide) => Math.abs(Math.log(total(exercise, top, perSide)) - expected)
  // Without a precedent it has to be evident: a bad month is not half the weight.
  return off(true) + (usual ? 0.1 : 0.3) < off(false)
}
