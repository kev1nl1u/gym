import { transaction } from './db.js'
import { rankExercises } from './names.js'
import { likelySide } from './side.js'
import { composePlan, freshStrips } from './compose.js'
import { learnHabits } from './habits.js'
import { copyOf, draftPlan, sortSheets, typedPlan } from './sheets.js'
import { parsePlan } from './parse.js'
import { arrange, dayOf, EQUIPMENT, FREE, goal, plain, sameName, stepFor, UNDATED } from '../public/js/shared.js'
import { CATALOG, exactMuscle, groupOf, MUSCLES } from './catalog.js'
import { bar, noted, oneRepMax, rewrite, said, suggest } from './suggest.js'
import { asked, createForecast, strengthOf } from './forecast.js'
import { HttpError, moment, number, text } from './util.js'

const id = (v) => number(v, 'Identificativo', 1, Number.MAX_SAFE_INTEGER, { required: true, int: true })
const list = (v, label, max) => {
  if (!Array.isArray(v) || v.length > max) throw new HttpError(400, `${label}: elenco non valido.`)
  return v
}
const DAY = 86_400_000
/** A day as in the database, "2026-12-24". */
function date(v, label) {
  const day = text(v, label, 10, { required: true })
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day))) throw new HttpError(400, `${label}: data non valida.`)
  return day
}
const slashed = (day) => day.split('-').reverse().join('/')

/**
 * When a sheet, `p`, was really left: the next one can be from after a pause. Two weeks between them do not make it a sheet that was
 * used again, unless there are workouts that say so.
 */
const LEFT = `COALESCE((SELECT min(z.started_on) FROM pauses z WHERE z.started_on > p.started_on AND z.started_on < p.ended_on AND z.ended_on >= date(p.ended_on, '-14 days')
  AND NOT EXISTS (SELECT 1 FROM workout_days l JOIN plan_days d ON d.id = l.day_id JOIN workouts w ON w.id = l.workout_id WHERE d.plan_id = p.id AND w.started_at >= z.ended_on)), p.ended_on)`
const SHEET = `p.id, p.name, p.raw_text, p.active, p.created_at, p.started_on, ${LEFT} AS ended_on`

export function createStore(db) {
  const all = (sql, ...a) => db.prepare(sql).all(...a)
  const get = (sql, ...a) => db.prepare(sql).get(...a)
  const run = (sql, ...a) => db.prepare(sql).run(...a)
  const now = () => new Date().toISOString()
  const need = (row, what) => {
    if (!row) throw new HttpError(404, `${what}: non esiste più.`)
    return row
  }

  // --- Exercises -------------------------------------------------------------
  const exercises = () => all('SELECT * FROM exercises ORDER BY name COLLATE NOCASE').map((e) => ({ ...e, custom: !e.base }))

  /** Names written on the sheets with the exercise they stand for, the latest meaning of each. */
  function labels() {
    const latest = new Map()
    for (const l of all(`SELECT i.label, i.exercise_id AS id, COALESCE(e.base, e.name) AS name FROM plan_items i JOIN plan_days d ON d.id = i.day_id JOIN exercises e ON e.id = i.exercise_id
      ORDER BY d.plan_id DESC`)) if (!latest.has(plain(l.label))) latest.set(plain(l.label), l)
    return [...latest.values()]
  }

  /**
   * Exercises with every name they can be found by: `own` the ones associated by hand, `labels` the ones that
   * mean it on the latest sheet, `sheets` all the ones joined to it, on older sheets too, `aliases` built in.
   */
  function directory() {
    const written = Map.groupBy(labels(), (l) => l.id)
    const own = Map.groupBy(all('SELECT label, exercise_id AS id FROM aliases ORDER BY label COLLATE NOCASE'), (l) => l.id)
    const usual = new Map(CATALOG.map((e) => [e.name, e.aliases]))
    const joined = Map.groupBy(all('SELECT DISTINCT label, exercise_id AS id FROM plan_items ORDER BY label COLLATE NOCASE'), (l) => l.id)
    const used = new Set(all('SELECT exercise_id AS id FROM plan_items UNION SELECT exercise_id FROM sets').map((r) => r.id))
    const work = usualWork()
    return exercises().map(({ pattern, ratio, base, ...e }) => ({
      ...e, exact: exactMuscle({ ...e, base }), used: used.has(e.id), usual: work.get(e.id), own: (own.get(e.id) ?? []).map((l) => l.label),
      labels: (written.get(e.id) ?? []).map((l) => l.label).filter((l) => !sameName(l, e.name)),
      sheets: (joined.get(e.id) ?? []).map((l) => l.label).filter((l) => plain(l) !== plain(e.name)),
      aliases: [...(base && base !== e.name ? [base] : []), ...(usual.get(base) ?? [])],
    }))
  }
  /** The sets and repetitions each exercise was last asked for, on a sheet or by who added it to a workout: Map of its id -> { sets, reps, timed }. */
  const usualWork = () => new Map(all(`SELECT i.exercise_id AS id, i.sets, i.reps_max AS reps, i.timed, p.started_on AS date FROM plan_items i JOIN plan_days d ON d.id = i.day_id JOIN plans p ON p.id = d.plan_id
    UNION ALL SELECT i.exercise_id, i.sets, i.reps, i.timed, w.started_at FROM workout_items i JOIN workouts w ON w.id = i.workout_id WHERE i.added AND i.sets ORDER BY date`)
    .map(({ id: exerciseId, sets, reps, timed }) => [exerciseId, { sets, reps, timed: Boolean(timed) }]))

  /**
   * Names that the reader of the sheets should know besides the built-in ones; `text`: how one was read. The last ones
   * count more. Here and in everything that reads a sheet `name` is the one of the built-in list: see called().
   */
  const vocabulary = () => [
    ...all('SELECT r.text, r.label, COALESCE(e.base, e.name) AS name FROM readings r JOIN exercises e ON e.id = r.exercise_id'),
    ...exercises().filter((e) => e.custom || e.name !== e.base).map((e) => ({ label: e.name, name: e.base ?? e.name })),
    ...labels().map((l) => ({ label: l.label, name: l.name })),
    ...all('SELECT a.label, COALESCE(e.base, e.name) AS name FROM aliases a JOIN exercises e ON e.id = a.exercise_id'),
  ]
  /** How the owner's sheets are made: see habits.js. */
  const habits = () => learnHabits([...Map.groupBy(all(`SELECT d.plan_id AS plan, COALESCE(e.base, e.name) AS name, e.muscle FROM plan_items i JOIN plan_days d ON d.id = i.day_id
    JOIN exercises e ON e.id = i.exercise_id ORDER BY d.plan_id, d.pos, i.pos`), (i) => i.plan).values()])

  /** A plan just read, with the exercises called as the owner calls them. names: Map of old -> new. */
  function called(plan, names = new Map(exercises().filter((e) => e.base && e.base !== e.name).map((e) => [e.base, e.name]))) {
    const now = (name) => names.get(name) ?? name
    const item = (i) => ({ ...i, name: now(i.name), ...(i.proposed && { proposed: now(i.proposed) }), ...(i.guesses && { guesses: i.guesses.map((g) => ({ ...g, name: now(g.name) })) }) })
    return { ...plan, days: plan.days.map((d) => ({ ...d, items: d.items.map(item) })) }
  }

  /** Remembers a correction, so the same handwriting is recognised next time. */
  function learn(read, label, exerciseId) {
    if (plain(read).replaceAll(' ', '').length < 4) return
    run('INSERT INTO readings (text, exercise_id, label) VALUES (?, ?, ?) ON CONFLICT(text) DO UPDATE SET exercise_id = excluded.exercise_id, label = excluded.label', read, exerciseId, label)
  }

  const kind = (b) => {
    const muscle = groupOf(b.muscle)
    if (!MUSCLES.includes(muscle) || !EQUIPMENT.includes(b.equipment)) throw new HttpError(400, 'Scegli muscolo e attrezzo.')
    return [muscle, b.equipment]
  }

  /** The name of an exercise and the ones associated with it, once it is certain that no other exercise is called so. */
  function readNames(b, exerciseId) {
    const name = text(b.name, 'Nome', 80, { required: true })
    const names = [...new Map(list(b.names ?? [], 'Nomi associati', 40).map((n) => text(n, 'Nome associato', 80)).filter((n) => plain(n) && plain(n) !== plain(name)).reverse().map((n) => [plain(n), n])).values()].reverse()
    for (const e of exercises()) {
      const taken = e.id !== exerciseId && [name, ...names].find((n) => [e.name, e.base ?? ''].some((x) => plain(x) === plain(n)))
      if (taken) throw new HttpError(409, `“${taken}” è già il nome di un esercizio${e.name === taken ? '' : ` (${e.name})`}.`)
    }
    return { name, names }
  }
  function associate(exerciseId, names) {
    run('DELETE FROM aliases WHERE exercise_id = ?', exerciseId)
    for (const n of names) run('INSERT INTO aliases (text, label, exercise_id) VALUES (?, ?, ?) ON CONFLICT(text) DO UPDATE SET label = excluded.label, exercise_id = excluded.exercise_id', plain(n), n, exerciseId)
  }

  function createExercise(b) {
    return transaction(db, () => {
      const { name, names } = readNames(b, null)
      const exerciseId = Number(run('INSERT INTO exercises (name, muscle, equipment) VALUES (?, ?, ?)', name, ...kind(b)).lastInsertRowid)
      associate(exerciseId, names)
      return directory().find((e) => e.id === exerciseId)
    })
  }

  function updateExercise(exerciseId, b) {
    return transaction(db, () => {
      const before = need(get('SELECT * FROM exercises WHERE id = ?', exerciseId), 'Esercizio')
      const { name, names } = readNames(b, exerciseId)
      run('UPDATE exercises SET name = ?, muscle = ?, equipment = ? WHERE id = ?', name, ...kind(b), exerciseId)
      // A page still open knows it by the old name; a built-in one is always found by the first it had.
      associate(exerciseId, before.base || plain(before.name) === plain(name) ? names : [...names, before.name])
      if (name !== before.name) {
        for (const d of all('SELECT id, data FROM drafts WHERE data IS NOT NULL')) run('UPDATE drafts SET data = ? WHERE id = ?', JSON.stringify(called(json(d.data), new Map([[before.name, name]]))), d.id)
      }
      return directory().find((e) => e.id === exerciseId)
    })
  }

  /** A name of the sheets that was joined to the wrong exercise goes to another one, with its weights and its workouts. */
  function moveLabel(exerciseId, b) {
    const label = text(b.label, 'Nome', 80, { required: true })
    const to = need(get('SELECT id FROM exercises WHERE id = ?', id(b.to)), 'Esercizio').id
    return transaction(db, () => {
      const same = (table) => all(`SELECT id, label FROM ${table} WHERE exercise_id = ?`, exerciseId).filter((r) => plain(r.label) === plain(label))
      const items = same('plan_items')
      for (const i of items) run('UPDATE plan_items SET exercise_id = ? WHERE id = ?', to, i.id)
      for (const table of ['sets', 'workout_items']) for (const s of same(table)) run(`UPDATE ${table} SET exercise_id = ? WHERE id = ?`, to, s.id)
      for (const r of all('SELECT text, label FROM readings WHERE exercise_id = ?', exerciseId)) if (plain(r.label) === plain(label)) run('UPDATE readings SET exercise_id = ? WHERE text = ?', to, r.text)
      run('UPDATE aliases SET exercise_id = ? WHERE exercise_id = ? AND text = ?', to, exerciseId, plain(label))
      return { moved: items.length }
    })
  }

  function deleteExercise(exerciseId) {
    const e = need(directory().find((x) => x.id === exerciseId), 'Esercizio')
    if (!e.custom) throw new HttpError(409, 'Esercizio dell’elenco di base: può essere solo modificato.')
    if (e.used) throw new HttpError(409, 'Esercizio usato in una scheda o in un allenamento.')
    run('DELETE FROM exercises WHERE id = ?', exerciseId)
  }

  const exerciseCalled = (name) => get('SELECT * FROM exercises WHERE name = ?', name) ?? get('SELECT * FROM exercises WHERE base = ?', name)
    ?? get('SELECT e.* FROM aliases a JOIN exercises e ON e.id = a.exercise_id WHERE a.text = ?', plain(name))

  /**
   * Exercise id for a name typed in a plan. New names are created with the
   * muscle and equipment chosen in the editor, or guessed from the closest one.
   */
  function exerciseIdFor({ name, muscle, equipment }) {
    const known = exerciseCalled(name)
    if (known) {
      if (muscle && equipment && !known.base) run('UPDATE exercises SET muscle = ?, equipment = ? WHERE id = ?', ...kind({ muscle, equipment }), known.id)
      return known.id
    }
    const [near] = rankExercises(name)
    const base = near?.score > 0.5 ? CATALOG.find((e) => e.name === near.name) : null
    return run('INSERT INTO exercises (name, muscle, equipment) VALUES (?, ?, ?)',
      name, ...kind({ muscle: muscle || (CATALOG.find((e) => e.name === near?.name) ?? CATALOG[0]).muscle, equipment: equipment || base?.equipment || 'macchina' })).lastInsertRowid
  }

  // --- Plans -----------------------------------------------------------------
  /** On the server, in the time zone it was started with (TZ). */
  const today = () => dayOf()

  const plans = () => all(`SELECT p.id, p.name, p.active, p.started_on AS startedOn, ${LEFT} AS endedOn,
      (SELECT count(*) FROM plan_days WHERE plan_id = p.id) AS days,
      (SELECT count(*) FROM plan_days WHERE plan_id = p.id AND todo) AS todo,
      (SELECT count(DISTINCT w.workout_id) FROM workout_days w JOIN plan_days d ON d.id = w.day_id WHERE d.plan_id = p.id) AS workouts,
      (SELECT id FROM photos WHERE plan_id = p.id ORDER BY pos, id LIMIT 1) AS photo
    FROM plans p ORDER BY p.active DESC, p.started_on DESC, p.id DESC`)

  /** tips: on the sheet in use, also the weights to start with where there is none yet. */
  function plan(planId, tips = false) {
    const p = need(get(`SELECT ${SHEET} FROM plans p WHERE p.id = ?`, planId), 'Scheda')
    const basis = tips && p.active && basisFor(planId)
    p.photos = all('SELECT id FROM photos WHERE plan_id = ? ORDER BY pos, id', planId).map((r) => r.id)
    const items = itemsByDay(planId)
    const done = doneIn(planId)
    p.days = all('SELECT id, name, todo FROM plan_days WHERE plan_id = ? ORDER BY pos', planId).map((d) => ({
      ...d,
      todo: Boolean(d.todo),
      items: (items.get(d.id) ?? []).map((i) => {
        const last = lastInPlan(p, i, done)
        return { ...i, last, tip: !last && basis ? withSuggestion(i, 0, basis).suggestion.weights : null }
      }),
    }))
    return { ...p, startedOn: p.started_on, endedOn: p.ended_on }
  }

  /** The exercises of every sheet, the one in use and then the latest first, to look one up. */
  const sheets = () => plans().map(({ id: planId }) => ({
    id: planId,
    items: plan(planId, true).days.flatMap((d) => d.items.map(({ strip, weightsAt, turn, rest, linked, notes, last, doubt, ...i }) => (
      { ...i, day: d.name, last: last && { sets: last.sets.map(({ weight }) => ({ weight })) } }))),
  }))

  /** The last workout of every exercise done while following a plan: Map of keyOf() -> { date, perSide, sets }. except: a workout that does not count. */
  function doneIn(planId, except = 0) {
    // With max() the other columns are the ones of its row.
    const rows = all(`WITH last AS (SELECT s.exercise_id, s.label, w.id AS workout_id, max(w.started_at) AS date FROM sets s JOIN workouts w ON w.id = s.workout_id
        WHERE w.id IN (SELECT l.workout_id FROM workout_days l JOIN plan_days d ON d.id = l.day_id WHERE d.plan_id = ?) AND w.id <> ? GROUP BY s.exercise_id, s.label)
      SELECT s.exercise_id AS exerciseId, s.label, last.date, s.weight, s.reps, s.timed, s.per_side AS perSide
      FROM last JOIN sets s ON s.workout_id = last.workout_id AND s.exercise_id = last.exercise_id AND s.label = last.label ORDER BY s.id`, planId, except)
    return new Map([...Map.groupBy(rows, keyOf)].map(([key, sets]) => [key, {
      date: sets[0].date, perSide: Boolean(sets[0].perSide), sets: sets.map(({ weight, reps, timed }) => ({ weight, reps, timed: Boolean(timed) })),
    }]))
  }

  /** Last weights used for an exercise while following this plan; without workouts, the ones on the sheet. done: see doneIn. */
  function lastInPlan({ id: planId, ended_on: endedOn }, item, done = doneIn(planId)) {
    const w = done.get(keyOf(item))
    if (w && (!item.weights.length || w.date.slice(0, 10) >= item.weightsAt)) return { ...w, sets: w.sets.map((s) => ({ ...s })) }
    return item.weights.length ? { date: endedOn ?? item.weightsAt, perSide: item.perSide, sets: written(item), noted: true } : null
  }

  /** Sets of one exercise, under one name, in a workout; they are all noted the same way. */
  function setsIn(workoutId, exerciseId, label, timed = null) {
    const sets = all(`SELECT weight, reps, timed, per_side FROM sets WHERE workout_id = ? AND exercise_id = ? AND label = ? ${timed === null ? '' : `AND timed = ${timed ? 1 : 0}`} ORDER BY id`, workoutId, exerciseId, label)
    return { perSide: Boolean(sets[0]?.per_side), sets: sets.map(({ per_side: _, ...s }) => ({ ...s, timed: Boolean(s.timed) })) }
  }

  /** The weights of a sheet as if they were sets, with the fewest repetitions asked. The lighter ones after them are no sets. */
  const written = (item) => Array.from({ length: item.scheme ? item.scheme.length : Math.max(1, item.weights.length) }, (_, n) => ({
    weight: item.weights[Math.min(n, item.weights.length - 1)], reps: goal(item, n)?.min ?? 8, timed: item.timed,
  }))

  const json = (text) => (text ? JSON.parse(text) : null)
  /** The exercises of some days: Map of day -> list. where: a condition on `d`, the days. */
  const itemsWhere = (where, ...values) => new Map([...Map.groupBy(all(`SELECT i.day_id AS dayId, i.exercise_id AS exerciseId, i.label, e.name, e.equipment, i.per_side AS perSide, i.sets, i.reps_min AS repsMin,
      i.reps_max AS repsMax, i.scheme, i.timed, i.finish, i.hold, i.rest, i.weights, i.weights_at AS weightsAt, i.linked, i.notes, i.strip, i.doubt
    FROM plan_items i JOIN exercises e ON e.id = i.exercise_id JOIN plan_days d ON d.id = i.day_id WHERE ${where} ORDER BY d.plan_id, d.pos, i.pos`, ...values), (i) => i.dayId)].map(([dayId, rows]) => [dayId, rows
    .map(({ dayId: _, ...i }) => ({ ...i, perSide: Boolean(i.perSide), timed: Boolean(i.timed), linked: Boolean(i.linked), scheme: json(i.scheme), finish: json(i.finish), weights: json(i.weights) ?? [], strip: json(i.strip), doubt: json(i.doubt) }))
    // Alternated with the next one, or with the one before.
    .map((i, n, list) => ({ ...i, turn: i.linked || Boolean(list[n - 1]?.linked) }))]))
  const itemsByDay = (planId) => itemsWhere('d.plan_id = ?', planId)
  const dayItems = (dayId) => itemsWhere('d.id = ?', dayId).get(dayId) ?? []

  /** Whether every exercise of a day has a weight on this sheet, written or lifted. */
  function isDefined(dayId) {
    const p = get(`SELECT ${SHEET} FROM plan_days d JOIN plans p ON p.id = d.plan_id WHERE d.id = ?`, dayId)
    const items = dayItems(dayId)
    const done = doneIn(p.id)
    return items.length > 0 && items.every((i) => i.equipment === 'corpo' || i.timed || lastInPlan(p, i, done))
  }

  /** A day is left for later, or not any more. */
  function markDay(dayId, b) {
    need(run('UPDATE plan_days SET todo = ? WHERE id = ?', b.todo ? 1 : 0, dayId).changes, 'Giorno')
  }

  const itemsOf = (planId) => [...itemsByDay(planId).values()].flat()
  /** The sets of an entry for forecast.js: what is written on a sheet has the repetitions in the middle of the ones asked. */
  const tried = (last, item) => (last.noted ? last.sets.map((s, n) => ({ ...s, reps: asked(item, n) })) : last.sets)

  /** What follows a set without a pause: see public/js/shared.js. */
  function readFinish(f, who) {
    if (!f) return null
    const noted = f.weights?.length ? { weights: list(f.weights, `${who}, pesi`, 6).map((kg) => number(kg, `${who}, peso`, 0, 1000, { required: true })) } : {}
    const few = (v, what, most) => (v ? { [what === 'pause' ? 'pauses' : 'reps']: list(v, `${who}, ${what}`, 5).map((n) => number(n, `${who}, ${what}`, 1, most, { required: true, int: true })) } : {})
    if (f.type === 'isomix') return { type: 'isomix' }
    if (f.type === 'scalare') return { type: 'scalare', ...few(f.reps, 'ripetizioni', 50), ...noted }
    if (f.type === 'es') return { type: 'es', times: number(f.times ?? 1, `${who}, volte a esaurimento`, 1, 5, { int: true }), ...few(f.pauses, 'pause', 300) }
    if (f.type === 'drop') return { type: 'drop', reps: number(f.reps, `${who}, ripetizioni di scarico`, 1, 50, { required: true, int: true }), pct: number(f.pct, `${who}, percentuale di scarico`, 5, 90, { required: true, int: true }), ...noted }
    throw new HttpError(400, `${who}: tecnica non valida.`)
  }

  /** What is still to be checked about an exercise, as the editor needs it: see composePlan. null when nothing is. */
  function readDoubt(i, who) {
    if (!i.check) return null
    const few = (v, read) => list(v ?? [], who, 20).slice(0, 5).map(read)
    const short = (v) => text(v, who, 200)
    return JSON.stringify({
      check: true, checkSets: Boolean(i.checkSets), unknown: Boolean(i.unknown), read: short(i.read), proposed: short(i.proposed),
      guesses: few(i.guesses, (g) => ({ label: short(g.label), name: short(g.name) })), setsGuesses: few(i.setsGuesses, short),
    })
  }

  /** Where an exercise is on the photos: see stripOf in compose.js. */
  function readStrip(s, who) {
    if (!s?.view) return null
    const four = (v, most) => list(v, `${who}, foto`, 4).map((n) => number(n, `${who}, foto`, 0, most, { required: true }))
    return JSON.stringify({ photo: id(s.photo), box: four(s.box, 1), view: four(s.view, 100) })
  }

  function savePlan(b, planId = null) {
    const name = text(b.name, 'Nome della scheda', 80, { required: true })
    const raw = text(b.rawText, 'Testo', 20_000)
    const draftId = b.draftId ? id(b.draftId) : null
    // A page opened before the photos were read again has the old pictures of the rows.
    const sheet = draftId && Array.isArray(b.days) ? freshStrips({ days: b.days, unread: [] }, photosIn(draftId)) : b
    const days = list(sheet.days, 'Giorni', 14).map((d) => ({
      id: d.id ? id(d.id) : null,
      name: text(d.name, 'Nome del giorno', 60, { required: true }),
      todo: d.todo ? 1 : 0,
      items: list(d.items, 'Esercizi', 40).map((i) => {
        const name = text(i.name, 'Nome dell’esercizio', 80, { required: true })
        const who = text(i.label, 'Nome sulla scheda', 80) || name
        const scheme = i.scheme?.length ? list(i.scheme, `${who}, ripetizioni`, 12).map((n) => number(n, `${who}, ripetizioni`, 1, 100, { required: true, int: true })) : null
        let lo = number(i.repsMin, `${who}, ripetizioni`, 1, 3600, { int: true })
        let hi = number(i.repsMax, `${who}, ripetizioni`, 1, 3600, { int: true })
        lo ??= hi
        hi ??= lo
        if (lo > hi) [lo, hi] = [hi, lo]
        if (scheme) [lo, hi] = [Math.min(...scheme), Math.max(...scheme)]
        return {
          name, label: who, lo, hi,
          // Another exercise than the one it was taken for: worth remembering.
          read: i.unknown || i.proposed === name ? '' : text(i.read, 'Testo letto', 200),
          doubt: d.todo ? readDoubt(i, who) : null,
          was: i.exerciseId ? id(i.exerciseId) : null,
          strip: readStrip(i.strip, who),
          muscle: text(i.muscle, 'Muscolo', 40),
          equipment: text(i.equipment, 'Attrezzo', 40),
          sets: scheme ? scheme.length : number(i.sets, `${who}, serie`, 1, 20, { int: true }),
          scheme: scheme && JSON.stringify(scheme),
          timed: i.timed ? 1 : 0,
          finish: i.finish ? JSON.stringify(readFinish(i.finish, who)) : null,
          hold: number(i.hold, `${who}, isohold`, 1, 60, { int: true }),
          perSide: i.perSide ? 1 : 0,
          linked: i.linked ? 1 : 0,
          rest: number(i.rest, `${who}, recupero`, 0, 900, { int: true }),
          weights: JSON.stringify(list(i.weights ?? [], `${who}, pesi`, 12).map((kg) => number(kg, `${who}, peso`, 0, 1000, { required: true }))),
          notes: text(i.notes, `${who}, note`, 200),
        }
      }),
    }))
    const startedOn = date(b.startedOn || today(), 'Data della scheda')
    if (!days.some((d) => d.items.length)) throw new HttpError(400, 'Aggiungi almeno un esercizio.')
    const photoIds = list(b.photoIds ?? [], 'Foto', 10).map(id)

    return transaction(db, () => {
      // Saved already, and the answer got lost: a second tap must not make a second plan.
      if (draftId && !get('SELECT 1 FROM drafts WHERE id = ?', draftId)) throw new HttpError(409, 'Bozza già salvata o eliminata. Controlla l’elenco delle schede.')
      if (planId) {
        need(get('SELECT 1 FROM plans WHERE id = ?', planId), 'Scheda')
        run('UPDATE plans SET name = ?, raw_text = ?, started_on = ? WHERE id = ?', name, raw, startedOn, planId)
      } else {
        planId = Number(run('INSERT INTO plans (name, raw_text, created_at, started_on) VALUES (?, ?, ?, ?)', name, raw, now(), startedOn).lastInsertRowid)
        // An old sheet goes straight to the history, without taking the place of the one in use.
        if (!b.old) activate(planId)
      }
      chainHistory()
      const { ended_on: endedOn } = get(`SELECT ${LEFT} AS ended_on FROM plans p WHERE p.id = ?`, planId)
      // Weights left as they were keep their date, so what was lifted since still counts more.
      const dated = new Map(all(`SELECT i.exercise_id AS e, i.label, i.weights, i.weights_at AS at FROM plan_items i JOIN plan_days d ON d.id = i.day_id WHERE d.plan_id = ?`, planId).map((i) => [`${i.e} ${i.label} ${i.weights}`, i.at]))
      // Exercises made for a name nobody had settled yet.
      const unsettled = new Map(all(`SELECT i.exercise_id AS id, i.label FROM plan_items i JOIN plan_days d ON d.id = i.day_id WHERE d.plan_id = ? AND i.doubt ->> '$.unknown'`, planId).map((i) => [i.id, i.label]))
      // Days keep their id across edits, so past workouts stay linked to them.
      const before = new Map(all('SELECT id, todo FROM plan_days WHERE plan_id = ?', planId).map((d) => [d.id, d.todo]))
      const old = new Set(before.keys())
      days.forEach((d, pos) => {
        let dayId = d.id
        if (dayId && old.delete(dayId)) run('UPDATE plan_days SET name = ?, pos = ?, todo = ? WHERE id = ?', d.name, pos, d.todo, dayId)
        else dayId = Number(run('INSERT INTO plan_days (plan_id, pos, name, todo) VALUES (?, ?, ?, ?)', planId, pos, d.name, d.todo).lastInsertRowid)
        run('DELETE FROM plan_items WHERE day_id = ?', dayId)
        const taken = new Set()
        d.items.forEach((i, n) => {
          const exerciseId = exerciseIdFor(i)
          if (i.read) learn(i.read, i.label, exerciseId)
          // The same exercise twice in a day keeps two histories: "Panca piana" and "Panca piana (2)".
          let { label } = i
          for (let k = 2; taken.has(label.toLowerCase()); k++) label = `${i.label} (${k})`
          taken.add(label.toLowerCase())
          // Its name is settled now: what was lifted in the meantime follows.
          if (unsettled.has(i.was) && exerciseId !== i.was) {
            for (const table of ['sets', 'workout_items']) {
              run(`UPDATE ${table} SET exercise_id = ?, label = ? WHERE exercise_id = ? AND label = ? AND workout_id IN
                (SELECT l.workout_id FROM workout_days l JOIN plan_days d ON d.id = l.day_id WHERE d.plan_id = ?)`, exerciseId, label, i.was, unsettled.get(i.was), planId)
            }
          }
          run(`INSERT INTO plan_items
            (day_id, pos, exercise_id, sets, reps_min, reps_max, scheme, timed, finish, hold, rest, weights, weights_at, per_side, label, linked, notes, strip, doubt)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          dayId, n, exerciseId, i.sets, i.lo, i.hi, i.scheme, i.timed, i.finish, i.hold, i.rest, i.weights, dated.get(`${exerciseId} ${label} ${i.weights}`) ?? endedOn ?? today(), i.perSide, label, i.linked && n < d.items.length - 1 ? 1 : 0, i.notes, i.strip, i.doubt)
        })
        // Left for later the last time, and its weights are all there now.
        if (d.todo && before.get(dayId) && d.items.some((i) => i.weights !== '[]') && isDefined(dayId)) markDay(dayId, { todo: false })
      })
      for (const gone of old) run('DELETE FROM plan_days WHERE id = ?', gone)
      for (const e of unsettled.keys()) {
        run(`DELETE FROM exercises WHERE id = ? AND base IS NULL AND NOT EXISTS (SELECT 1 FROM plan_items WHERE exercise_id = exercises.id)
          AND NOT EXISTS (SELECT 1 FROM sets WHERE exercise_id = exercises.id) AND NOT EXISTS (SELECT 1 FROM aliases WHERE exercise_id = exercises.id)`, e)
      }
      for (const photo of photoIds) run('UPDATE photos SET plan_id = ?, draft_id = NULL WHERE id = ? AND plan_id IS NULL', planId, photo)
      if (draftId) {
        run('UPDATE photos SET plan_id = ?, draft_id = NULL WHERE draft_id = ?', planId, draftId)
        run('DELETE FROM drafts WHERE id = ?', draftId)
      }
      return plan(planId)
    })
  }

  // --- Drafts: sheets uploaded and not saved yet -------------------------------
  const addDraft = (data, createdAt = now()) => Number(run('INSERT INTO drafts (data, created_at, updated_at) VALUES (?, ?, ?)', data, createdAt, now()).lastInsertRowid)

  /** The plan as it is in the editor. Its values are checked when it is saved for good. */
  function draftData(data) {
    const isObject = (x) => x !== null && typeof x === 'object'
    if (!Array.isArray(data?.days) || !data.days.every((d) => Array.isArray(d?.items) && d.items.every(isObject)) || !Array.isArray(data.unread)) throw new HttpError(400, 'Bozza non valida.')
    return JSON.stringify(data)
  }

  /** What a typed text says, and the same as a plan to check. */
  const parse = (written) => called(parsePlan(written, vocabulary()))
  const typed = (written) => called(typedPlan(written, vocabulary(), today()))

  /** A sheet typed by hand: it has no photos to wait for. */
  function newDraft(data) {
    const draftId = addDraft(draftData(data))
    run('UPDATE drafts SET opened = 1 WHERE id = ?', draftId)
    return { id: draftId }
  }

  const photosIn = (draftId) => all('SELECT id, rows, COALESCE(taken_at, created_at) AS at FROM photos WHERE draft_id = ? ORDER BY pos, id', draftId)
    .map((p) => { const page = json(p.rows); return { photo: p.id, at: Date.parse(p.at), read: Boolean(page), failed: Boolean(page?.failed), ink: page?.ink ?? null, lines: page?.lines ?? [] } })

  function draft(draftId) {
    const d = need(get('SELECT id, data FROM drafts WHERE id = ?', draftId), 'Bozza')
    return { id: d.id, data: json(d.data), photos: photosIn(d.id).map(({ photo, read, failed }) => ({ id: photo, read, failed })) }
  }

  /** From now on the draft changes only by hand. */
  function openDraft(draftId) {
    const { data } = draft(draftId)
    if (data) run('UPDATE drafts SET opened = 1, data = ? WHERE id = ?', JSON.stringify(freshStrips(data, photosIn(draftId))), draftId)
    return draft(draftId)
  }

  function saveDraft(draftId, data) {
    need(run('UPDATE drafts SET data = ?, updated_at = ?, opened = 1 WHERE id = ?', draftData(data), now(), draftId).changes, 'Bozza')
  }

  /** `ready`: its photos were read, there is a plan to check; `cropped`: the first photo is in its final form. */
  const drafts = () => all("SELECT * FROM drafts ORDER BY COALESCE(data ->> '$.startedOn', '9999') DESC, created_at, id").map((d) => {
    const photos = all('SELECT id, rows IS NOT NULL AS read FROM photos WHERE draft_id = ? ORDER BY pos, id', d.id)
    const data = json(d.data)
    const items = data?.days.flatMap((x) => x.items) ?? []
    const due = data?.days.filter((x) => !x.todo).flatMap((x) => x.items) ?? []
    return {
      id: d.id, name: data?.name ?? null, createdAt: d.created_at,
      // The day in the editor when the sheet had none is not to be compared with the others.
      startedOn: data?.name === UNDATED ? null : data?.startedOn ?? null, dateDoubt: Boolean(data?.dateDoubt), photos: photos.map((p) => ({ id: p.id, cropped: Boolean(p.read) })),
      ready: Boolean(data) && photos.every((p) => p.read), items: items.length, checks: due.filter((i) => i.check).length,
    }
  })

  /** Returns the photos deleted with it: { id, files }. */
  function deleteDraft(draftId) {
    return transaction(db, () => {
      const photos = all('SELECT id, file, cut, strips FROM photos WHERE draft_id = ?', draftId).map((p) => ({ id: p.id, files: filesOf(p) }))
      run('DELETE FROM photos WHERE draft_id = ?', draftId)
      run('DELETE FROM drafts WHERE id = ?', draftId)
      return photos
    })
  }

  const filesOf = ({ file, cut, strips }) => [file, cut, strips].filter(Boolean)

  /** Every photo belongs to a draft until its plan is saved, so it can always be seen and deleted. */
  function addPhoto(file, mime, { draftId = null, takenAt = null, createdAt = now() } = {}) {
    return transaction(db, () => {
      const draft = draftId ?? addDraft(null, createdAt)
      const pos = draftId ? get('SELECT count(*) AS n FROM photos WHERE draft_id = ?', draftId).n : 0
      return { id: Number(run('INSERT INTO photos (file, mime, created_at, draft_id, taken_at, pos) VALUES (?, ?, ?, ?, ?, ?)', file, mime, createdAt, draft, takenAt, pos).lastInsertRowid), draft }
    })
  }

  /** What was found on a photo, null to read it again, and the files made from it. Returns the ones not needed any more. */
  function setPage(photoId, page, { cut = null, strips = null } = {}) {
    const before = need(get('SELECT cut, strips FROM photos WHERE id = ?', photoId), 'Foto')
    run('UPDATE photos SET rows = ?, cut = ?, strips = ? WHERE id = ?', page && JSON.stringify(page), cut, strips, photoId)
    const { draft: draftId } = get('SELECT p.draft_id AS draft FROM photos p JOIN drafts d ON d.id = p.draft_id WHERE p.id = ? AND d.opened', photoId) ?? {}
    // The plan is being checked already: only the exercises of this photo are added to it, once.
    const opened = page && draftId ? draft(draftId).data : null
    if (opened && !opened.days.some((d) => d.items.some((i) => i.strip?.photo === photoId))) {
      run('UPDATE drafts SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(withPhoto(opened, photosIn(draftId), photoId)), now(), draftId)
    }
    return [before.cut, before.strips].filter(Boolean)
  }

  /**
   * A plan with the exercises of one more photo, each in its day. `corrected`: the same exercises
   * when someone has already checked them.
   */
  function withPhoto(data, pages, photoId, corrected = []) {
    const page = pages.find((p) => p.photo === photoId)
    if (copyOf(page, pages.filter((p) => p !== page))) return data
    const place = ({ strip }) => (strip ? `${strip.photo} ${strip.box}` : '')
    const known = new Map(corrected.map((i) => [place(i), i]))
    const { days, unread } = called(composePlan(pages, habits()))
    const next = { ...data, days: data.days.filter((d) => d.items.length).map((d) => ({ ...d, items: [...d.items] })), unread: [...data.unread, ...unread.filter((u) => u.strip?.photo === photoId)] }
    let at = -1
    for (const { name, items } of days) {
      const found = next.days.findIndex((d) => d.name === name)
      if (found >= 0) at = found
      const own = items.filter((i) => i.strip.photo === photoId).map((i) => known.get(place(i)) ?? i)
      if (!own.length) continue
      if (found >= 0) next.days[found].items.push(...own)
      else next.days.splice(++at, 0, { name, items: own })
    }
    return next
  }

  /** Moves a photo, with its exercises as they are now, to another draft or to a new one. */
  function movePhoto(photoId, target) {
    return transaction(db, () => {
      const { draft: from } = need(get('SELECT draft_id AS draft FROM photos WHERE id = ? AND draft_id IS NOT NULL', photoId), 'Foto')
      const to = target ? draft(target).id : addDraft(null)
      if (to === from) return { id: to }
      const { data } = draft(from)
      const mine = (x) => x.strip?.photo === photoId
      const corrected = data?.days.flatMap((d) => d.items.filter(mine)) ?? []
      run('UPDATE photos SET draft_id = ?, pos = (SELECT COALESCE(max(pos), -1) + 1 FROM photos WHERE draft_id = ?) WHERE id = ?', to, to, photoId)
      const left = photosIn(from)
      if (!left.length && !data?.days.some((d) => d.items.some((i) => !mine(i)))) run('DELETE FROM drafts WHERE id = ?', from)
      else if (data) {
        const days = data.days.map((d) => ({ ...d, items: d.items.filter((i) => !mine(i)) })).filter((d) => d.items.length)
        run('UPDATE drafts SET data = ?, opened = 1 WHERE id = ?', JSON.stringify({ ...data, days: days.length ? days : [{ name: 'Giorno A', items: [] }], unread: data.unread.filter((u) => !mine(u)) }), from)
      }
      const pages = photosIn(to)
      const old = draft(to).data ?? { ...draftPlan(pages, habits(), today()), days: [], unread: [] }
      run('UPDATE drafts SET data = ?, updated_at = ?, opened = 1 WHERE id = ?', JSON.stringify(withPhoto(old, pages, photoId, corrected)), now(), to)
      return { id: to }
    })
  }

  /** Makes a plan of every sheet in the photos nobody has checked yet: see sheets.js. */
  function arrangeDrafts() {
    const loose = all('SELECT id FROM drafts d WHERE NOT opened AND EXISTS (SELECT 1 FROM photos WHERE draft_id = d.id)').map((d) => d.id)
    const pages = loose.flatMap((d) => photosIn(d).map((p) => ({ ...p, draft: d })))
    if (!pages.length || pages.some((p) => !p.read)) return
    const [ways, day] = [habits(), today()]
    transaction(db, () => {
      const free = new Set(loose)
      for (const sheet of sortSheets(pages, ways)) {
        const to = sheet.map((p) => p.draft).find((d) => free.has(d)) ?? addDraft(null)
        free.delete(to)
        sheet.forEach((p, pos) => run('UPDATE photos SET draft_id = ?, pos = ? WHERE id = ?', to, pos, p.photo))
        run('UPDATE drafts SET data = ? WHERE id = ?', JSON.stringify(called(draftPlan(sheet, ways, day))), to)
      }
      for (const d of free) run('DELETE FROM drafts WHERE id = ?', d)
    })
  }

  /** Photos that no plan and no draft shows: one draft each, to go on with or to delete. */
  function adoptPhotos() {
    for (const p of all('SELECT id, created_at FROM photos WHERE plan_id IS NULL AND draft_id IS NULL')) {
      run('UPDATE photos SET draft_id = ? WHERE id = ?', addDraft(null, p.created_at), p.id)
    }
  }

  /** Takes out the photos whose file is not there any more, after a copy without them: their sheets stay, without pictures. onDisk: Set of files. */
  function forgetPhotos(onDisk) {
    transaction(db, () => {
      const gone = new Set(all('SELECT id, file FROM photos').filter((p) => !onDisk.has(p.file)).map((p) => p.id))
      if (!gone.size) return
      for (const p of gone) run('DELETE FROM photos WHERE id = ?', p)
      const bare = (i) => (gone.has(i.strip?.photo) ? { ...i, strip: null } : i)
      for (const i of all('SELECT id, strip FROM plan_items WHERE strip IS NOT NULL')) if (gone.has(json(i.strip).photo)) run('UPDATE plan_items SET strip = NULL WHERE id = ?', i.id)
      for (const { id: draftId, data } of all('SELECT id, data FROM drafts')) {
        if (data) {
          const d = json(data)
          run('UPDATE drafts SET data = ? WHERE id = ?', JSON.stringify({ ...d, days: d.days.map((x) => ({ ...x, items: x.items.map(bare) })), unread: d.unread.map(bare) }), draftId)
        } else if (!get('SELECT 1 FROM photos WHERE draft_id = ?', draftId)) run('DELETE FROM drafts WHERE id = ?', draftId)
      }
    })
  }

  /** Every old sheet lasted until the next one began, also when one is added in between. */
  function chainHistory() {
    run(`UPDATE plans SET ended_on = COALESCE((SELECT min(n.started_on) FROM plans n WHERE n.started_on > plans.started_on), ended_on, ?) WHERE active = 0`, today())
  }

  function activate(planId) {
    const { started_on: start } = need(get('SELECT started_on FROM plans WHERE id = ?', planId), 'Scheda')
    // The plan in use so far ends when the new one starts, and moves to the history.
    run('UPDATE plans SET ended_on = CASE WHEN ? > started_on THEN ? ELSE ? END WHERE active = 1 AND id <> ?', start, start, today(), planId)
    run('UPDATE plans SET active = (id = ?)', planId)
    run('UPDATE plans SET ended_on = NULL WHERE id = ?', planId)
  }

  /** The sheet in use goes to the history, with no other one in its place. It ends when the next one starts, or today. */
  function archive(planId) {
    need(get('SELECT 1 FROM plans WHERE id = ?', planId), 'Scheda')
    run('UPDATE plans SET active = 0 WHERE id = ?', planId)
    chainHistory()
  }

  /** Deletes a plan and returns the photo files to remove. Workouts stay in the history. */
  function deletePlan(planId) {
    return transaction(db, () => {
      const { active } = need(get('SELECT active FROM plans WHERE id = ?', planId), 'Scheda')
      const files = all('SELECT file, cut, strips FROM photos WHERE plan_id = ?', planId).flatMap(filesOf)
      run('DELETE FROM photos WHERE plan_id = ?', planId)
      run('DELETE FROM plans WHERE id = ?', planId)
      if (active) run('UPDATE plans SET active = 1, ended_on = NULL WHERE id = (SELECT id FROM plans ORDER BY started_on DESC, id DESC LIMIT 1)')
      return files
    })
  }

  // --- Pauses: times without training -------------------------------------------
  const pauses = () => all('SELECT id, started_on AS startedOn, ended_on AS endedOn FROM pauses ORDER BY started_on')

  function savePause(b, pauseId = 0) {
    const [from, to] = [date(b.startedOn, 'Inizio'), date(b.endedOn, 'Fine')]
    if (from >= to) throw new HttpError(400, 'La fine deve essere dopo l’inizio.')
    // Where the owner is it can be tomorrow already.
    if (to > dayOf(Date.now() + DAY)) throw new HttpError(400, 'La fine non può essere nel futuro.')
    const other = pauses().find((p) => p.id !== pauseId && p.startedOn < to && p.endedOn > from)
    // Saved already, and the answer got lost.
    if (!pauseId && other?.startedOn === from && other.endedOn === to) return
    if (other) throw new HttpError(409, `Si sovrappone alla pausa dal ${slashed(other.startedOn)} al ${slashed(other.endedOn)}.`)
    // The first and the last day can be of training.
    const inside = all('SELECT started_at AS date FROM workouts ORDER BY started_at').map((w) => dayOf(Date.parse(w.date))).filter((d) => d > from && d < to)
    if (inside.length) throw new HttpError(409, inside.length > 1 ? `Nel periodo ci sono ${inside.length} allenamenti, il primo il ${slashed(inside[0])}.` : `Nel periodo c’è un allenamento, il ${slashed(inside[0])}.`)
    const sheet = plans().find((p) => p.startedOn >= from && p.endedOn && p.endedOn <= to && itemsOf(p.id).some((i) => i.weights.length))
    if (sheet) throw new HttpError(409, `La scheda “${sheet.name}” è tutta nel periodo indicato.`)
    if (pauseId) need(run('UPDATE pauses SET started_on = ?, ended_on = ? WHERE id = ?', from, to, pauseId).changes, 'Pausa')
    else run('INSERT INTO pauses (started_on, ended_on) VALUES (?, ?)', from, to)
  }

  // --- Suggestions -----------------------------------------------------------
  /** `label` null: whatever name the exercise had. */
  function lastSession(exerciseId, label, timed, exceptWorkout) {
    const w = get(`SELECT w.id, w.started_at AS date, s.label FROM sets s JOIN workouts w ON w.id = s.workout_id
      WHERE s.exercise_id = ? AND (? IS NULL OR s.label = ?) AND s.timed = ? AND w.id <> ? ORDER BY w.started_at DESC, s.id LIMIT 1`, exerciseId, label, label, timed ? 1 : 0, exceptWorkout)
    return w && { date: w.date, label: w.label, workoutId: w.id, ...setsIn(w.id, exerciseId, w.label, timed) }
  }

  /** The most recent old sheet with a weight for this exercise, seen as a session. */
  function oldSheet(exerciseId, label, timed) {
    const row = get(`SELECT i.scheme, i.reps_min AS repsMin, i.reps_max AS repsMax, i.weights, i.timed, i.per_side AS perSide, i.label, p.name, ${LEFT} AS date FROM plan_items i
      JOIN plan_days d ON d.id = i.day_id JOIN plans p ON p.id = d.plan_id
      WHERE i.exercise_id = ? AND (? IS NULL OR i.label = ?) AND i.timed = ? AND p.active = 0 AND i.weights <> '[]' AND i.weights IS NOT NULL ORDER BY date DESC LIMIT 1`, exerciseId, label, label, timed ? 1 : 0)
    return row && { date: row.date, plan: row.name, label: row.label, perSide: Boolean(row.perSide), sets: written({ ...row, scheme: json(row.scheme), weights: json(row.weights), timed: Boolean(row.timed) }) }
  }

  /** Last time of an exercise: under the same name if there is one, otherwise under another. */
  function lastTime(item, exceptWorkout) {
    for (const label of [item.label, null]) {
      const done = lastSession(item.exerciseId, label, item.timed, exceptWorkout)
      const old = oldSheet(item.exerciseId, label, item.timed)
      if (done || old) return done && (!old || done.date >= old.date) ? done : old
    }
    return null
  }

  function person() {
    const s = settings()
    return { mass: get('SELECT kg FROM body ORDER BY date DESC LIMIT 1')?.kg ?? null, sex: s.sex, level: s.level }
  }

  /**
   * Everything lifted before a sheet, for forecast.js: the last weights of every exercise on every sheet, then the workouts
   * done without one. Of the sheet itself only what was done in its workouts counts, not what is written on it. except: the workout that asks,
   * or its own sets would change the weights of the exercises still to do.
   */
  function lifted(planId, except = 0) {
    const byId = new Map(exercises().map((e) => [e.id, e]))
    const sheets = all(`SELECT ${SHEET} FROM plans p ORDER BY p.started_on, p.id`)
    const rows = sheets.flatMap((p, period) => {
      const done = doneIn(p.id, except)
      return itemsOf(p.id).flatMap((item) => {
        const last = lastInPlan(p, p.id === planId ? { ...item, weights: [] } : item, done)
        return last ? { ...last, exercise: byId.get(item.exerciseId), item, label: item.label, period, own: p.id === planId, plan: last.noted ? p.name : null, sets: tried(last, item) } : []
      })
    })
    const free = all(`SELECT DISTINCT w.id, w.started_at AS date, s.exercise_id AS exerciseId, s.label FROM sets s JOIN workouts w ON w.id = s.workout_id
      WHERE NOT EXISTS (SELECT 1 FROM workout_days l JOIN plan_days d ON d.id = l.day_id JOIN plan_days o ON o.plan_id = d.plan_id JOIN plan_items i ON i.day_id = o.id
        WHERE l.workout_id = w.id AND i.exercise_id = s.exercise_id AND i.label = s.label) AND w.id <> ? ORDER BY w.started_at`, except)
    for (const w of free) {
      const period = Math.max(0, sheets.findLastIndex((p) => p.started_on <= w.date.slice(0, 10)))
      rows.push({ ...setsIn(w.id, w.exerciseId, w.label), date: w.date, exercise: byId.get(w.exerciseId), item: {}, label: w.label, period, plan: null })
    }
    return rows.sort((a, b) => a.period - b.period || (a.date < b.date ? -1 : 1))
  }
  /** What the suggestions of a sheet start from, worked out once and only if needed. day: when it is from, if it is an old one; except: see lifted(). */
  function basisFor(planId, { day = null, except = 0 } = {}) {
    let forecast
    return { planId, forecast: () => (forecast ??= createForecast(lifted(planId, except), day, pauses())) }
  }

  /** One line of a workout: two names of the same exercise are two lines. */
  const keyOf = ({ exerciseId, label }) => `${exerciseId}|${label}`

  /** On a sheet just started the weights come from everything lifted before; then from one workout to the next. */
  function withSuggestion(item, workoutId, { planId, forecast }) {
    const exercise = need(get('SELECT * FROM exercises WHERE id = ?', item.exerciseId), 'Esercizio')
    const session = lastTime(item, workoutId)
    // Without a plan the weight is noted like the last time.
    const perSide = item.free ? Boolean(session?.perSide) : item.perSide
    const followed = Boolean(session?.workoutId) && (Boolean(item.free) || (sameName(session.label, item.label)
      && Boolean(get('SELECT 1 FROM workout_days l JOIN plan_days d ON d.id = l.day_id WHERE l.workout_id = ? AND d.plan_id = ?', session.workoutId, planId))))
    // Repetitions may be unknown without a plan: the ones of the last time, or from one workout to the next a range around them.
    const reps = item.free && !item.repsMin && session?.sets[0].reps
    const [repsMin, repsMax] = !reps ? [item.repsMin, item.repsMax] : !followed ? [reps, reps] : reps <= 6 ? [4, 6] : reps <= 12 ? [8, 12] : [12, 20]
    const target = { ...item, exercise, perSide, repsMin, repsMax }
    // A weight added to the body belongs to the name it was used with: "Sit up con peso".
    const own = exercise.equipment !== 'corpo' || !session || sameName(session.label, item.label) ? session : null
    return {
      ...item,
      key: keyOf(item),
      name: exercise.name,
      equipment: exercise.equipment,
      // Smaller changes of weight than usual, where they were already used.
      step: forecast().step(exercise) < stepFor(exercise.equipment) ? forecast().step(exercise) : null,
      perSide,
      last: session,
      followed,
      suggestion: suggest({ target, session: own, followed, forecast: forecast(), person: person(), writtenAt: item.weightsAt }),
    }
  }

  /**
   * For the editor, about each exercise of a sheet: { perSide, weights, reason }. Whether its weights are the ones of a side
   * (see side.js; without weights, as the last time) and the ones to start with: the same that its workouts will propose.
   */
  function tips(b) {
    const day = b.inUse || Number.isNaN(Date.parse(b.startedOn)) ? null : b.startedOn
    const basis = basisFor(b.planId ? id(b.planId) : null, { day })
    const count = (v, most) => (Number.isInteger(v) && v > 0 && v <= most ? v : null)
    return list(b.items, 'Esercizi', 560).map((i) => {
      const exercise = exerciseCalled(text(i.name, 'Nome', 80))
      if (!exercise) return null
      const item = {
        exerciseId: exercise.id, label: text(i.label, 'Nome', 80) || exercise.name, sets: count(i.sets, 20), repsMin: count(i.repsMin, 3600), repsMax: count(i.repsMax, 3600),
        scheme: Array.isArray(i.scheme) && i.scheme.length && i.scheme.length <= 12 && i.scheme.every((r) => count(r, 100)) ? i.scheme : null,
        timed: Boolean(i.timed), finish: readFinish(i.finish, exercise.name), hold: count(i.hold, 60), notes: text(i.notes, 'Note', 200), turn: Boolean(i.turn), weights: [],
      }
      const typed = list(i.weights ?? [], 'Pesi', 12).filter((kg) => typeof kg === 'number' && kg > 0)
      const sets = typed.length ? written({ ...item, weights: typed }).map((s, n) => ({ ...s, reps: asked(item, n) })) : []
      const guess = () => (sets.length ? !item.timed && likelySide({ exercise, item, sets }, basis.forecast()) : basis.forecast().side(exercise.id))
      const perSide = typeof i.perSide === 'boolean' ? i.perSide : guess()
      const { weights, reason } = withSuggestion({ ...item, perSide }, 0, basis).suggestion
      return { perSide, weights, reason }
    })
  }

  /** The days of a sheet with the weights to use today: all it takes to start a workout, also where there is no network. */
  function daysOf(planId) {
    const basis = basisFor(planId)
    const items = itemsByDay(planId)
    return all('SELECT id, name, todo FROM plan_days WHERE plan_id = ? ORDER BY pos', planId)
      .map((d) => ({ ...d, todo: Boolean(d.todo), items: (items.get(d.id) ?? []).map((i) => withSuggestion(i, 0, basis)) }))
  }

  // --- Workouts --------------------------------------------------------------
  /** As the devices keep it: see public/js/workouts.js. uid: the code it was given by the one it was started on. */
  function workout(uid) {
    const { id: workoutId, ...w } = need(get('SELECT id, uid, name, started_at AS startedAt, finished_at AS finishedAt FROM workouts WHERE uid = ?', uid), 'Allenamento')
    const sets = all('SELECT uid, exercise_id AS exerciseId, label, weight, reps, timed, per_side AS perSide, created_at AS at FROM sets WHERE workout_id = ? ORDER BY id', workoutId)
      .map((s) => ({ ...s, timed: Boolean(s.timed), perSide: Boolean(s.perSide), key: keyOf(s) }))
    const days = all('SELECT day_id AS id FROM workout_days WHERE workout_id = ? ORDER BY rowid', workoutId).map((d) => d.id)
    // For what is not on the sheet everything counts, also what is written on it: the weights of another day.
    const [own, any] = [days.length ? get('SELECT plan_id FROM plan_days WHERE id = ?', days[0]).plan_id : null, null].map((planId) => basisFor(planId, { except: workoutId }))
    const items = new Map()
    const add = (item) => { if (!items.has(keyOf(item))) items.set(keyOf(item), withSuggestion(item, workoutId, item.free ? any : own)) }
    const placed = all('SELECT exercise_id AS exerciseId, label, added, sets, reps, timed FROM workout_items WHERE workout_id = ? ORDER BY pos', workoutId)
    for (const d of days) for (const i of dayItems(d)) add(i)
    for (const i of placed) if (i.added) add(freeItem(i.exerciseId, i.label, i))
    for (const s of sets) add(freeItem(s.exerciseId, s.label, { timed: s.timed }))
    return { ...w, days, items: arrange([...items.values()], placed.map(keyOf)), sets }
  }

  /** An exercise that is not on the sheet. sets, reps: what is wanted of it, if somebody has said it. */
  const freeItem = (exerciseId, label, { sets = null, reps = null, timed = false }) => ({
    exerciseId, label, sets, repsMin: reps, repsMax: reps, scheme: null, timed: Boolean(timed), finish: null, hold: null, rest: null, weights: [], linked: false, notes: '', free: true,
  })

  /**
   * What a device has to say about a workout: the days it is made of, its exercises when they were put in another order or are more than the ones
   * of the sheet, the sets that are new or were corrected, the ones taken away, whether it is over. It can say it twice, or hours later and all together, once it has a network again: every workout and every set has a code made there,
   * and the time it was done. known: the workout was already here, so not to be made again after it was deleted.
   * Returns { over, refused: { code of a set: why it was not taken } }.
   */
  function saveWorkout(b) {
    const uid = text(b.uid, 'Codice', 64, { required: true })
    const known = () => get('SELECT id, finished_at FROM workouts WHERE uid = ?', uid)
    return transaction(db, () => {
      if (!known()) {
        if (b.known) need(null, 'Allenamento')
        // One at a time: who starts another one is done with it.
        if (!b.finished) for (const w of all('SELECT id FROM workouts WHERE finished_at IS NULL')) finish(w.id)
        run('INSERT INTO workouts (uid, name, started_at) VALUES (?, ?, ?)', uid, FREE, moment(b.startedAt) ?? now())
      }
      const { id: workoutId, finished_at: finished } = known()
      for (const d of list(b.days ?? [], 'Giorni', 14)) addDay(workoutId, id(d))
      if (b.items) placeItems(workoutId, list(b.items, 'Esercizi', 200))
      const refused = {}
      for (const s of list(b.sets ?? [], 'Serie', 500)) {
        try { putSet(workoutId, s) } catch (err) {
          if (!(err instanceof HttpError)) throw err
          refused[s?.uid] = err.message
        }
      }
      for (const set of list(b.removed ?? [], 'Serie', 500)) run('DELETE FROM sets WHERE uid = ? AND workout_id = ?', text(set, 'Codice', 64), workoutId)
      if (b.finished || finished) finish(workoutId)
      return { over: Boolean(b.finished || finished), refused }
    })
  }

  /** Another block of the plan can join a workout, like the abs. A day taken off the sheet in the meantime is left out. */
  function addDay(workoutId, dayId) {
    const day = get('SELECT name FROM plan_days WHERE id = ?', dayId)
    if (!day || !run('INSERT INTO workout_days VALUES (?, ?) ON CONFLICT DO NOTHING', workoutId, dayId).changes) return
    run('UPDATE workouts SET name = CASE name WHEN ? THEN ? ELSE name || ? END WHERE id = ?', FREE, day.name, ` + ${day.name}`, workoutId)
  }

  /** All the exercises of a workout, first to last. added: not on its sheet. */
  function placeItems(workoutId, items) {
    run('DELETE FROM workout_items WHERE workout_id = ?', workoutId)
    items.forEach((i, pos) => {
      // Deleted in the meantime from the list of the exercises: nobody has done it.
      const exercise = get('SELECT name FROM exercises WHERE id = ?', id(i.exerciseId))
      if (!exercise) return
      run('INSERT INTO workout_items (workout_id, pos, exercise_id, label, added, sets, reps, timed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        workoutId, pos, id(i.exerciseId), text(i.label, 'Nome', 80) || exercise.name, i.added ? 1 : 0, ...wantedOf(i))
    })
  }
  /** Sets, repetitions or seconds, and which of the two, as they are asked for an exercise that is not on the sheet. */
  const wantedOf = (i) => [number(i.sets, 'Serie', 1, 20, { int: true }), number(i.reps, i.timed ? 'Secondi' : 'Ripetizioni', 1, 3600, { int: true }), i.timed ? 1 : 0]

  function putSet(workoutId, s) {
    const { name } = need(get('SELECT name FROM exercises WHERE id = ?', id(s.exerciseId)), 'Esercizio')
    run(`INSERT INTO sets (uid, workout_id, exercise_id, weight, reps, timed, per_side, created_at, label) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET weight = excluded.weight, reps = excluded.reps WHERE workout_id = excluded.workout_id`,
    text(s.uid, 'Codice', 64, { required: true }), workoutId, id(s.exerciseId), number(s.weight, 'Peso', 0, 1000, { required: true }),
    number(s.reps, s.timed ? 'Secondi' : 'Ripetizioni', 1, 3600, { required: true, int: true }), s.timed ? 1 : 0, s.perSide ? 1 : 0, moment(s.at) ?? now(), text(s.label, 'Nome', 80) || name)
  }

  /** It ended with its last set, whenever somebody says so: who forgets it open has not trained all night. */
  function finish(workoutId) {
    const { last } = get('SELECT max(created_at) AS last FROM sets WHERE workout_id = ?', workoutId)
    // An empty one was opened by mistake: do not keep it.
    if (!last) return run('DELETE FROM workouts WHERE id = ?', workoutId)
    if (!run('UPDATE workouts SET finished_at = max(started_at, ?) WHERE id = ? AND finished_at IS NULL', last, workoutId).changes) return
    // A day left for later was done, and nothing is missing.
    for (const d of all('SELECT d.id FROM workout_days w JOIN plan_days d ON d.id = w.day_id WHERE w.workout_id = ? AND d.todo', workoutId)) if (isDefined(d.id)) markDay(d.id, { todo: false })
  }

  const history = () => all(`SELECT w.uid, w.name, w.started_at AS date, w.finished_at AS finished, count(s.id) AS sets,
      count(DISTINCT s.exercise_id) AS exercises, COALESCE(sum(CASE WHEN s.timed THEN 0 ELSE s.weight * s.reps END), 0) AS volume
    FROM workouts w LEFT JOIN sets s ON s.workout_id = w.id WHERE w.finished_at IS NOT NULL
    GROUP BY w.id ORDER BY w.started_at DESC LIMIT 200`)

  /** Every workout with an exercise and, for the sheets followed before the app, the last weights noted on them, as they were noted. */
  function occasions(exerciseId) {
    const onSheets = new Map(all(`SELECT DISTINCT ${SHEET} FROM plan_items i JOIN plan_days d ON d.id = i.day_id JOIN plans p ON p.id = d.plan_id WHERE i.exercise_id = ?`, exerciseId)
      .map((p) => [p.id, { ...p, items: itemsOf(p.id).filter((i) => i.exerciseId === exerciseId) }]))
    const list = all('SELECT DISTINCT w.id, w.uid, w.started_at AS date, s.label FROM sets s JOIN workouts w ON w.id = s.workout_id WHERE s.exercise_id = ?', exerciseId).map((w) => {
      // The sheet it was done from, when the exercise is on it.
      const sheet = all('SELECT DISTINCT d.plan_id AS id FROM workout_days l JOIN plan_days d ON d.id = l.day_id WHERE l.workout_id = ?', w.id).map((p) => onSheets.get(p.id)).find(Boolean)
      return { date: w.date, plan: null, label: w.label, workout: w.uid, ...setsIn(w.id, exerciseId, w.label), planId: sheet?.id, item: sheet?.items.find((i) => i.label === w.label) ?? {} }
    })
    for (const p of onSheets.values()) {
      for (const [label, items] of Map.groupBy(p.items.filter((i) => i.weights.length), (i) => i.label)) {
        // Followed in the app: its workouts are already in the list.
        const followed = get(`SELECT 1 FROM sets s JOIN workout_days l ON l.workout_id = s.workout_id JOIN plan_days d ON d.id = l.day_id WHERE d.plan_id = ? AND s.exercise_id = ? AND s.label = ?`, p.id, exerciseId, label)
        const [item] = items.sort((x, y) => Math.max(...y.weights) - Math.max(...x.weights))
        if (!followed) list.push({ plan: p.name, planId: p.id, label, item, ...lastInPlan(p, item) })
      }
    }
    return list
  }

  /**
   * The same, oldest first, all in the notation of the most recent one, with the strength of each (`max`) worked out as in
   * forecast.js. guess: how it went since the last time, judged from the other exercises, up to `sets`, the same work today.
   */
  function exerciseHistory(exerciseId) {
    const exercise = need(get('SELECT * FROM exercises WHERE id = ?', exerciseId), 'Esercizio')
    const list = occasions(exerciseId)
    list.sort((x, y) => (x.date < y.date ? -1 : 1))
    const perSide = Boolean(list.at(-1)?.perSide)
    const sessions = list.map((w) => {
      const sets = w.sets.map((s) => ({ ...s, weight: rewrite(exercise, s.weight, w.perSide, perSide) }))
      const strength = strengthOf({ exercise, perSide: w.perSide, item: w.item, sets: tried(w, w.item) })
      // A weight added to the body says little about the whole.
      const max = strength === null ? Math.max(0, ...sets.filter((s) => !s.timed).map((s) => oneRepMax(s.weight, s.reps))) : noted(exercise, Math.exp(strength), perSide)
      return { date: w.date, plan: w.plan, planId: w.planId ?? null, workout: w.workout ?? null, label: w.label, sets, top: Math.max(...sets.map((s) => s.weight)), reps: Math.max(...sets.map((s) => s.reps)), max: tenth(max) }
    })
    const forecast = basisFor(null).forecast()
    const now = forecast.today(exerciseId)
    if (!now?.points.length) return { perSide, sessions, guess: null }
    const { item, sets } = now.last
    const target = { ...item, exercise, perSide, ...(!goal(item) && !item.finish && { repsMin: sets[0].reps, repsMax: sets[0].reps }) }
    return {
      perSide,
      sessions,
      guess: {
        others: now.others,
        points: now.points.map((p, n) => ({ date: n === now.points.length - 1 ? today() : p.date, max: tenth(noted(exercise, Math.exp(p.strength), perSide)) })),
        sets: forecast.weights(target, now.best).map((weight, n) => ({ weight, reps: goal(target, n)?.min ?? 8 })),
      },
    }
  }
  const tenth = (n) => Math.round(n * 10) / 10

  /**
   * For the calculator: how strong the owner is today on every exercise with a weight, also on the ones left for long or
   * never done. kg: the whole load for one repetition; others: how many of the same muscle it was judged from.
   */
  function strengths() {
    const forecast = basisFor(null).forecast()
    return exercises().flatMap((exercise) => {
      const done = forecast.today(exercise.id)
      const found = done ?? (exercise.equipment === 'corpo' ? null : forecast.similar(exercise))
      if (!found) return []
      const step = forecast.step(exercise)
      return {
        id: exercise.id, kg: Math.round(100 * Math.exp(found.best)) / 100, bar: bar(exercise), perSide: forecast.side(exercise.id), step: step < stepFor(exercise.equipment) ? step : null,
        last: done && { date: done.last.date, plan: done.last.plan, text: said(done.last) }, others: done?.points.length ? done.others : null, names: found.names ?? null,
      }
    })
  }

  // --- Profile ---------------------------------------------------------------
  function settings() {
    const s = Object.fromEntries(all('SELECT key, value FROM settings').map((r) => [r.key, r.value]))
    return { sex: s.sex ?? 'm', level: s.level ?? 'principiante' }
  }
  function saveSettings(b) {
    if (!['m', 'f'].includes(b.sex) || !['principiante', 'intermedio', 'avanzato'].includes(b.level)) throw new HttpError(400, 'Profilo non valido.')
    for (const key of ['sex', 'level']) run('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, b[key])
    return settings()
  }
  const body = () => all('SELECT date, kg FROM body ORDER BY date')
  function saveBody(b) {
    run('INSERT INTO body VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET kg = excluded.kg', date(b.date, 'Giorno'), number(b.kg, 'Massa corporea', 25, 350, { required: true }))
    return body()
  }

  function state() {
    const active = get('SELECT id, name, started_on AS startedOn FROM plans WHERE active = 1')
    return {
      exercises: directory(),
      muscles: MUSCLES,
      equipment: EQUIPMENT,
      plans: plans(),
      pauses: pauses(),
      drafts: drafts(),
      plan: active ? { ...active, days: daysOf(active.id) } : null,
      open: get('SELECT uid FROM workouts WHERE finished_at IS NULL ORDER BY id DESC LIMIT 1')?.uid ?? null,
      lastByDay: Object.fromEntries(all(`SELECT d.day_id AS d, max(w.started_at) AS date FROM workout_days d JOIN workouts w ON w.id = d.workout_id
        WHERE w.finished_at IS NOT NULL GROUP BY d.day_id`).map((r) => [r.d, r.date])),
      trained: all(`SELECT exercise_id AS id FROM sets UNION SELECT exercise_id FROM plan_items WHERE weights <> '[]'`).map((r) => r.id),
      body: body(),
      settings: settings(),
    }
  }

  return {
    state, vocabulary, createExercise, updateExercise, moveLabel, deleteExercise, markDay, plan, sheets, savePlan, deletePlan, activate, archive,
    parse, typed, newDraft, draft, openDraft, saveDraft, deleteDraft, addPhoto, setPage, movePhoto, arrangeDrafts, adoptPhotos, forgetPhotos,
    workout, saveWorkout, deleteWorkout: (uid) => { run('DELETE FROM workouts WHERE uid = ?', uid) },
    savePause, deletePause: (pauseId) => { run('DELETE FROM pauses WHERE id = ?', pauseId) },
    /** An exercise to add to a workout, with the weight for the sets and repetitions wanted. workout: its code, because its own sets do not count. */
    suggestFor(exerciseId, { workout, label, ...wanted }) {
      const { name } = need(get('SELECT name FROM exercises WHERE id = ?', exerciseId), 'Esercizio')
      const [sets, reps, timed] = wantedOf(wanted)
      const except = get('SELECT id FROM workouts WHERE uid = ?', workout ?? '')?.id ?? 0
      return withSuggestion(freeItem(exerciseId, label || name, { sets, reps, timed }), except, basisFor(null, { except }))
    },
    tips, history, exerciseHistory, strengths, saveSettings, saveBody,
    deleteBody: (date) => { run('DELETE FROM body WHERE date = ?', date); return body() },
    /** Photos of the drafts still to be read, also after a restart of the server. */
    unreadPhotos: () => all('SELECT id FROM photos WHERE draft_id IS NOT NULL AND rows IS NULL ORDER BY id').map((p) => p.id),
    photo: (photoId) => need(get('SELECT * FROM photos WHERE id = ?', photoId), 'Foto'),
    /** Files on disk that the database does not know. */
    strayFiles(onDisk) {
      const known = new Set(all('SELECT file, cut, strips FROM photos').flatMap(filesOf))
      return onDisk.filter((f) => !known.has(f))
    },
  }
}
