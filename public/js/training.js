import {
  html, useEffect, useRef, useState, api, Icon, ErrorNote, Loading, Dialog, NumberInput, Top, Named,
  useLoad, useWakeLock, go, num, big, ago, arrange, clock, counted, plural, goal, held, lighter, moveTurn, stepFor, target, targetParts, turnsOf, isBodyweight,
} from './ui.js'
import { FirstSteps, Trouble } from './account.js'
import { AddExercise, ChangeExercise } from './added.js'
import { atHand } from './api.js'
import { columnsFor, DoneSet, Head, Lines, short, Turns } from './board.js'
import { Drafts, PlanSource } from './plans.js'
import { clearReminders, remind } from './push.js'
import { FREE } from './shared.js'
import { useWorkouts, workouts } from './workouts.js'

const DEFAULT_REST = 90

export function Training({ state, refresh }) {
  const going = useWorkouts().find((w) => !w.finishedAt)
  // The weight of an exercise added where there is no network comes from these.
  useEffect(() => { atHand('strengths') }, [])
  if (going) return html`<${Session} key=${going.uid} workout=${going} state=${state} refresh=${refresh} />`
  const start = state.plan ? html`<${Days} state=${state} refresh=${refresh} />`
    : html`<main class="page"><${Top} title="Carica la scheda" /><${PlanSource} /><${Drafts} state=${state} refresh=${refresh} /><${FreeStart} />${!state.plans.length && html`<${FirstSteps} />`}</main>`
  return state.open && !workouts.isOver(state.open) ? html`<${Resume} key=${state.open} uid=${state.open} refresh=${refresh}>${start}<//>` : start
}

const FreeStart = () => html`<p class="aside"><button class="link" onClick=${() => workouts.begin()}>${FREE}</button></p>`

/** One going on that this device does not have: started on another one. Without a network another can be started: children. */
function Resume({ uid, refresh, children }) {
  const { data, error, reload } = useLoad(async () => {
    try { workouts.take(await api('GET', `workouts/${uid}`, undefined, { fresh: true })) } catch (err) {
      if (err.waits) return 'missing'
      if (err.status !== 404) throw err
    }
    // Forgotten there, or over in the meantime.
    await workouts.wake()
    if (!workouts.find(uid)) await refresh()
  }, [uid])
  if (data === 'missing') return children
  return html`<main class="page"><${Top} title="Allenamento" /><${ErrorNote} retry=${reload}>${error}<//>${!error && html`<${Loading} />`}</main>`
}

// --- Before starting: the days of the plan with today's weights ------------------

/** "Giorno A - Petto e tricipiti" -> ["Giorno A", "Petto e tricipiti"] */
const splitName = (name) => {
  const [short, ...rest] = name.split(' - ')
  return [short, rest.join(' - ')]
}
/** Blocks that go along with a day, instead of taking their turn. */
const isExtra = (d) => /^(addome|cardio|riscaldamento|extra)/i.test(d.name)

/** The first day still to be done for the first time, among the ones left for later; then the one after the last done, in the order of the plan. */
function nextDay(all, lastByDay) {
  const turns = all.filter((d) => !isExtra(d))
  const days = turns.length ? turns : all
  const open = days.find((d) => d.todo && d.items.length && !lastByDay[d.id])
  if (open) return open
  const done = days.filter((d) => lastByDay[d.id])
  if (!done.length) return days[0]
  const last = done.reduce((a, b) => (lastByDay[a.id] > lastByDay[b.id] ? a : b))
  return days[(days.indexOf(last) + 1) % days.length]
}

/**
 * The exercises of a day as they were put in order, or added, before starting it: for the next workout only, the sheet stays as it is.
 * On this device, until then.
 */
function usePrepared(day, days) {
  const [all, setAll] = useState(() => { try { return JSON.parse(localStorage.getItem('prepared')) ?? {} } catch { return {} } })
  const mine = all[day.id]
  function save(items) {
    // The ones of the sheets before go away.
    const next = Object.fromEntries(days.filter((d) => all[d.id] && d !== day).map((d) => [d.id, all[d.id]]))
    if (items && !(items.length === day.items.length && items.every((i, n) => i.key === day.items[n].key))) next[day.id] = { keys: items.map((i) => i.key), added: items.filter((i) => i.free) }
    setAll(next)
    Object.keys(next).length ? localStorage.setItem('prepared', JSON.stringify(next)) : localStorage.removeItem('prepared')
  }
  if (!mine) return { items: day.items, changed: false, save }
  return { items: arrange([...day.items, ...mine.added.filter((i) => !day.items.some((x) => x.key === i.key))], mine.keys), changed: true, save }
}

function Days({ state, refresh }) {
  // Abs and warm-ups after the days that take turns, wherever they are on the sheet.
  const days = [...state.plan.days].sort((a, b) => isExtra(a) - isExtra(b))
  // With the workouts that are still to be sent.
  const lastByDay = { ...state.lastByDay, ...Object.fromEntries(useWorkouts().flatMap((w) => w.days.map((d) => [d, w.startedAt]))) }
  const next = nextDay(days, lastByDay)
  const [id, setId] = useState(null)
  const chosen = days.find((d) => d.id === id) ?? next
  const [short, title] = splitName(chosen.name)
  const last = lastByDay[chosen.id]
  const { items, changed, save } = usePrepared(chosen, days)
  const [dialog, setDialog] = useState(null) // 'add', or the added exercise to change
  const [there, setThere] = useState(null) // one that somebody wanted to add, and is on the list already
  const close = () => setDialog(null)
  const change = (to) => { save(to); setThere(null); close() }
  // Long names do not fit side by side: the chosen day is never cut.
  const bar = useRef(null)
  useEffect(() => bar.current.querySelector('[aria-pressed="true"]').scrollIntoView({ block: 'nearest', inline: 'nearest' }), [chosen.id])

  return html`<main class="session">
    <nav class="days" ref=${bar} aria-label="Giorni della scheda">${days.map((d) => html`
      <button key=${d.id} class=${d.todo ? 'unsure' : ''} aria-pressed=${d === chosen} onClick=${() => setId(d.id)}>${splitName(d.name)[0]}${d.todo && html`<span class="sr">, da definire</span>`}</button>`)}</nav>
    <section class="lead">
      ${changed && html`<button class="link" onClick=${() => change(null)}>Ripristina</button>`}
      <h1>${title || short}</h1>
      <p>${chosen === next && !changed && 'In programma. '}${chosen.todo && html`<span class="unsure">Da definire. </span>`}${changed ? 'Modificato solo per questa volta.' : last ? `Ultima volta: ${ago(last)}.` : !chosen.todo && 'Mai eseguito.'}</p>
    </section>
    <div class="scroll">
      <${DayBoard} items=${items} there=${there} onMove=${(key, to) => change(moveTurn(items, key, to))} onChange=${setDialog} />
      <p class="aside"><button class="link" onClick=${() => setDialog('add')}><${Icon} name="plus" />Aggiungi esercizio</button>
        <button class="link" onClick=${() => workouts.begin()}>${FREE}</button></p>
    </div>
    <div class="dock"><button class="btn act" onClick=${() => { workouts.begin(chosen, items); save(null) }}>Inizia allenamento</button></div>
    ${dialog === 'add' ? html`<${AddExercise} state=${state} refresh=${refresh} items=${items} ways=${[['Aggiungi', (item) => change([...items, item])]]} onFound=${(item) => { close(); setThere({ key: item.key }) }} onClose=${close} />`
      : dialog && html`<${ChangeExercise} item=${dialog} onSave=${(item) => change(items.map((i) => (i === dialog ? item : i)))} onRemove=${() => change(items.filter((i) => i !== dialog))} onClose=${close} />`}
  </main>`
}

const unit = (item) => (item.perSide ? 'kg/lato' : 'kg')

/** The day before starting it, laid out like the board of the workout: the weight to load in every set. there: { key } of one to be seen; onChange: of one added to it. */
function DayBoard({ items, there, onMove, onChange }) {
  const columns = columnsFor(items.map((i) => i.sets ?? 1))
  const table = useRef(null)
  useEffect(() => table.current.querySelector('tr.on')?.scrollIntoView({ block: 'center' }), [there])
  return html`<table ref=${table} class="board attempts moves" data-rows data-columns=${columns}><${Head} columns=${columns} />
    <${Turns} items=${items} onMove=${onMove} row=${(item, bars) => {
      const { weights } = item.suggestion
      const cells = Array.from({ length: item.sets ?? 1 }, (_, n) => {
        const weight = weights[n] ?? weights.at(-1)
        const free = isBodyweight(item, weight)
        const text = free ? goal(item, n)?.max : weight
        const below = free && text ? (item.timed ? 's' : 'rip.') : aim(item, n)
        return html`<td key=${n} class="due"><span>${text ? num(text) : '-'}${below && html`<small>${below}</small>`}</span></td>`
      })
      const notes = [how(item, items), item.perSide && 'kg per lato'].filter(Boolean).join(', ')
      const name = item.free ? html`<button type="button" class="name" aria-label=${`Modifica ${item.label}`} onClick=${() => onChange(item)}>${item.label} <${Icon} name="pencil-simple" />${notes && html`<small>${notes}</small>`}</button>`
        : html`<${Named} item=${item}>${notes}<//>`
      return html`<${Lines} key=${item.key} columns=${columns} cells=${cells} name=${html`${bars}${name}`} class=${item.key === there?.key ? 'on' : ''} />`
    }} />
  </table>`
}

const inTurn = (items, item) => group(items, item).length > 1 && 'alternato'

/** How the sets are done, when their weight and repetitions do not say everything: "+ ES + ES", "a scalare". */
const technique = (item) => [targetParts({ ...item, hold: null })[1] || { isomix: 'isomix', scalare: 'a scalare' }[item.finish?.type], held(item), then(item)].filter(Boolean).join(', ')
const then = (item) => item.finish?.weights?.length > 0 && `poi ${lighter(item, item.suggestion.weights[0]).map(num).join(', ')} kg`

/** The same, and whether it is done in turn with others: what is under the name on the board. */
const how = (item, items) => [technique(item), inTurn(items, item)].filter(Boolean).join(', ')

/** Sets that have a weight each, instead of the one just used. */
const apart = (item) => Boolean(item.scheme) || item.suggestion.weights.length > 1

/** Repetitions to do in a set, as in the cells of the sets already done: "×8", "×8-10". */
function aim(item, n) {
  const reps = goal(item, n)
  if (reps) return `×${reps.min === reps.max ? reps.max : `${reps.min}-${reps.max}`}`
  return item.finish?.type === 'es' ? '×ES' : ''
}

// --- During the workout ------------------------------------------------------------

/** Exercises done in turn, one set each: the ones linked with `item`. */
const group = (items, item) => turnsOf(items).find((turn) => turn.includes(item))

// `key`: exercise and name, because a sheet can have the same exercise under two names.
const setsOf = (item, sets) => sets.filter((s) => s.key === item.key)
const missing = (item, sets) => setsOf(item, sets).length < (item.sets ?? 1)
/** Every set there was to do is done. One without a number of sets, from before they were asked, never ends by itself. */
const isOver = (items, sets) => items.some((i) => i.sets) && items.every((i) => !i.sets || !missing(i, sets))

/** Where to go after a set: { item, rest }. Between two exercises done in turn there is no rest. */
function following(items, item, sets) {
  const turn = group(items, item)
  const count = (i) => setsOf(i, sets).length
  const partner = turn.find((i) => missing(i, sets) && count(i) < count(item))
  if (partner) return { item: partner, rest: false }
  const again = turn.length > 1 ? turn.find((i) => missing(i, sets)) : missing(item, sets) && item
  if (again) return { item: again, rest: true }
  const at = items.indexOf(turn.at(-1)) + 1
  return { item: [...items.slice(at), ...items.slice(0, at)].find((i) => missing(i, sets)) ?? item, rest: true }
}

/**
 * The exercise to do now, after the turn of `key` was moved; list: the exercises as they were, next: as they are. The one that was to be done
 * stays, unless it was put off, or another one was put in front of it before it began.
 */
function firstAfter(list, next, key, item, sets) {
  const moved = group(list, list.find((i) => i.key === key))
  const [was, is] = [list, next].map((l) => l.indexOf(item))
  const todo = (some) => some.find((i) => missing(i, sets)) ?? item
  if (moved.includes(item)) return is > was ? todo([...next.slice(was), ...next]) : item
  const overtaken = list.indexOf(moved[0]) > was && next.indexOf(moved[0]) < is
  return overtaken && !group(list, item).some((i) => setsOf(i, sets).length) ? todo(moved) : item
}

/** Weight and repetitions to propose for the next set of an exercise. */
function proposal(item, sets) {
  const done = setsOf(item, sets)
  const last = done.at(-1)
  const { weights } = item.suggestion
  const free = item.equipment === 'corpo' || item.timed
  const planned = weights[done.length] ?? weights.at(-1) ?? (free ? 0 : null)
  const aim = goal(item, done.length)
  // Equal sets keep the weight just used; when repetitions change, every set has its own.
  // The goal stays the one of the plan, even after a set that fell short of it.
  return {
    weight: last && !apart(item) ? last.weight : planned,
    reps: aim ? (last && !item.scheme ? Math.min(aim.max, Math.max(aim.min, last.reps)) : aim.max)
      : last?.reps ?? item.last?.sets[0]?.reps ?? (item.timed ? 30 : 10),
  }
}

/** What to do right after the repetitions, without putting the weight down. */
function afterwards(item, weight) {
  const { finish } = item
  if (!finish) return ''
  if (finish.type === 'isomix') return 'tecnica isomix'
  if (finish.type === 'es') {
    if (finish.pauses?.length > 1) return finish.pauses.map((s) => `pausa ${s} s, a esaurimento`).join(', ')
    return `a esaurimento${item.repsMin && finish.times > 1 ? ` × ${finish.times}` : ''}${finish.pauses ? `, pausa ${finish.pauses[0]} s` : ''}`
  }
  const kg = lighter(item, weight).map(num)
  if (finish.type === 'drop') return `scarico: ${finish.reps} rip. ${kg.length ? `a ${kg.join(', ')} kg` : `con ${finish.pct}% in meno`}, senza pausa`
  if (finish.reps) return `a scalare: ${Array.from({ length: Math.max(finish.reps.length, kg.length) }, (_, k) => `${finish.reps[k] ?? finish.reps.at(-1)} rip.${kg[k] ? ` a ${kg[k]} kg` : ''}`).join(', ')}, senza pausa`
  return kg.length ? `a scalare: ${kg.join(' e ')} kg, senza pausa` : 'a scalare, senza pausa'
}

/** The set to do after the rest, for a notification: "Peck, serie 2 di 3: 10 kg × 10". null when all of them are done. */
function ahead(item, sets) {
  if (!missing(item, sets)) return null
  const { weight, reps } = proposal(item, sets)
  const load = isBodyweight(item, weight) || !weight ? '' : `${num(weight)} ${unit(item)} × `
  return `${item.label}, serie ${setsOf(item, sets).length + 1}${item.sets ? ` di ${item.sets}` : ''}: ${load}${reps}${item.timed ? ' s' : load ? '' : ' rip.'}`
}

/** The clock of the rest: { until, next }, `next` as said by ahead(). */
function useRest(workoutId) {
  const key = `rest-${workoutId}`
  const [rest, set] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
  })
  const [now, setNow] = useState(Date.now())
  const left = rest ? Math.max(0, Math.ceil((rest.until - now) / 1000)) : null
  const change = (value) => {
    setNow(Date.now())
    set(value)
    if (value) localStorage.setItem(key, JSON.stringify(value))
    else localStorage.removeItem(key)
    if (value || rest) remind(value?.next ? value : null)
  }
  // The server says it when the page is not in sight; with the page in sight the clock is enough, and nothing is sent.
  const latest = useRef(null)
  latest.current = rest
  useEffect(() => { if (left === 2 && document.visibilityState === 'visible') remind(null) }, [left])
  useEffect(() => {
    const turn = () => {
      const { until, next } = latest.current ?? {}
      if (document.visibilityState === 'visible') clearReminders()
      else if (next && until > Date.now()) remind({ until, next })
    }
    document.addEventListener('visibilitychange', turn)
    return () => document.removeEventListener('visibilitychange', turn)
  }, [])
  useEffect(() => {
    if (!left) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [left === null, left === 0])
  const running = useRef(false)
  useEffect(() => {
    if (left === 0 && running.current) navigator.vibrate?.([250, 120, 250])
    running.current = left > 0
  }, [left])
  return { rest, left, change }
}

/** workout: see workouts.js. It can change under the eyes, when it was touched on another device. */
function Session({ workout, state, refresh }) {
  const { items, sets } = workout
  const first = items.find((i) => missing(i, sets)) ?? items[0]
  const [currentKey, setCurrentKey] = useState(first?.key)
  const item = items.find((i) => i.key === currentKey) ?? first
  const [values, setValues] = useState(() => (item ? proposal(item, sets) : null))
  const offered = useRef({ key: item?.key, ...values }) // the last ones proposed
  const [edited, setEdited] = useState(null) // code of the set being corrected
  const [verdict, setVerdict] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [message, setMessage] = useState('')
  const [shown, setShown] = useState(null) // { key } of the exercise that was just added, or moved, to be kept in sight
  const clockState = useRest(workout.uid)
  // The clock stays readable from the bench.
  useWakeLock()

  const done = item ? setsOf(item, sets) : []
  const editing = done.find((s) => s.uid === edited)
  const refused = sets.filter((s) => s.refused)
  const blocks = (state.plan?.days ?? []).filter((d) => isExtra(d) && !workout.days.includes(d.id))
  const alone = !workout.days.length // without a sheet
  const pending = items.some((i) => missing(i, sets))

  function propose(next, list) {
    const now = proposal(next, list)
    offered.current = { key: next.key, ...now }
    setValues(now)
  }
  function select(next, list = sets) {
    setEdited(null)
    setCurrentKey(next.key)
    propose(next, list)
  }
  /** Chosen by hand: the notification at the end of the rest says it too. */
  function choose(next) {
    const { rest, left, change } = clockState
    const then = ahead(next, sets)
    if (left > 0 && then && then !== rest.next) change({ ...rest, next: then })
    select(next)
  }
  // The sheet was changed meanwhile: the numbers nobody has touched follow it.
  useEffect(() => {
    const { key, weight, reps } = offered.current
    if (item && !editing && (key !== item.key || (values.weight === weight && values.reps === reps))) propose(item, sets)
  }, [items])

  function save() {
    const set = { key: item.key, exerciseId: item.exerciseId, label: item.label, weight: values.weight ?? 0, reps: values.reps, timed: item.timed, perSide: item.perSide }
    const good = !short(item, set, done.length)
    const list = workouts.add(workout, [set]).sets
    setVerdict({ uid: list.at(-1).uid, good })
    const next = following(items, item, list)
    setMessage(`Serie ${done.length + 1} salvata${good ? '' : ', sotto le ripetizioni previste'}. ${next.item !== item ? `Ora ${next.item.label}.` : ''}`)
    const last = ends(list)
    clockState.change(next.rest && !last ? { until: Date.now() + (item.rest ?? DEFAULT_REST) * 1000, next: ahead(next.item, list) } : null)
    select(next.item, list)
    if (last) setDialog('finish')
  }

  /** Whether the sheet is done with these sets, and was not before. Without one there can always be another exercise. */
  const ends = (list) => !alone && isOver(items, list) && !isOver(items, sets)

  /** One tap for the whole exercise, when the sets were done without stopping to record them. */
  function saveAll() {
    const made = Array.from({ length: item.sets - done.length }, (_, k) => {
      const n = done.length + k
      return {
        key: item.key, exerciseId: item.exerciseId, label: item.label, timed: item.timed, perSide: item.perSide,
        weight: (k && apart(item) ? item.suggestion.weights[n] ?? item.suggestion.weights.at(-1) : null) ?? values.weight ?? 0,
        reps: (k ? goal(item, n)?.max : null) ?? values.reps,
      }
    })
    const list = workouts.add(workout, made).sets
    setVerdict(null)
    const next = following(items, item, list)
    setMessage(`${made.length} serie salvate. ${next.item !== item ? `Ora ${next.item.label}.` : ''}`)
    clockState.change(null)
    select(next.item, list)
    if (ends(list)) setDialog('finish')
  }

  const saveEdit = () => select(item, workouts.correct(workout, edited, { weight: values.weight ?? 0, reps: values.reps }).sets)
  const removeEdit = () => select(item, workouts.drop(workout, edited).sets)
  function edit(owner, set) {
    setCurrentKey(owner.key)
    setEdited(set.uid)
    setValues({ weight: set.weight, reps: set.reps })
  }

  /** One more exercise: to do now, in front of the one that was next, or at the end. */
  function add(added, now) {
    setDialog(null)
    const turn = now && item ? group(items, item) : null
    const at = turn ? items.indexOf(turn[0]) + (turn.some((i) => missing(i, sets)) ? 0 : turn.length) : items.length
    workouts.arrange(workout, [...items.slice(0, at), added, ...items.slice(at)])
    setMessage(`Aggiunto: ${added.label}.`)
    if (now) choose(added)
    else setShown({ key: added.key })
  }
  function change(added) {
    setDialog(null)
    workouts.arrange(workout, items.map((i) => (i === item ? added : i)))
    choose(added)
  }
  function takeAway() {
    setDialog(null)
    const at = items.indexOf(item)
    const left = items.filter((i) => i !== item)
    workouts.arrange(workout, left)
    const next = [...left.slice(at), ...left].find((i) => missing(i, sets)) ?? left.at(-1)
    if (next) choose(next)
  }

  /** Puts an exercise, and the ones done in turn with it, in another place. The one to do now can change: see firstAfter(). */
  function place(key, to) {
    const next = moveTurn(items, key, to)
    workouts.arrange(workout, next)
    const now = editing ? item : firstAfter(items, next, key, item, sets)
    if (now === item) setShown({ key })
    else choose(now)
  }

  function addBlock(d) {
    workouts.join(workout, d)
    if (!item && d.items.length) select(d.items[0])
  }

  const total = items.reduce((n, i) => n + (i.sets ?? 0), 0)
  return html`<main class="session live">
    <header class="top slim">
      <h1>${workout.name}</h1>
      <button class="link" onClick=${() => setDialog('finish')}>Termina</button>
    </header>

    ${item ? html`<${Attempt} item=${item} items=${items} done=${done.length} editing=${editing ? done.findIndex((s) => s.uid === editing.uid) + 1 : 0} values=${values} setValues=${setValues} onChange=${item.free && (() => setDialog('change'))} />`
      : html`<section class="lead"><h1>Aggiungi un esercizio</h1><p>Peso proposto in base alle ultime sedute.</p></section>`}

    <div class="scroll">
      ${items.length > 0 && html`<${Board} items=${items} sets=${sets} current=${item} editing=${editing} values=${values} fresh=${verdict?.uid} shown=${shown} onSelect=${choose} onEdit=${edit} onMove=${place} />`}
      <p class="aside">
        ${blocks.map((d) => html`<button key=${d.id} class="link" onClick=${() => addBlock(d)}><${Icon} name="plus" />${d.name}</button>`)}
        ${item && (pending || !alone) && html`<button class="link" onClick=${() => setDialog('add')}><${Icon} name="plus" />Aggiungi esercizio</button>`}</p>
    </div>

    <div class="dock">
      <p class="sr" role="status">${message}</p>
      <${ErrorNote} retry=${() => workouts.retry()}>${workout.error}<//>
      <${ErrorNote}>${refused.length > 0 && `${plural(refused.length, 'serie non accettata', 'serie non accettate')}. ${refused[0].refused}`}<//>
      <${Trouble} training />
      <${Clock} state=${clockState} verdict=${verdict} />
      ${item && html`<${Controls} item=${item} values=${values} setValues=${setValues} />
        ${editing ? html`<div class="pair">
            <button class="btn danger" onClick=${removeEdit}>Elimina serie</button>
            <button class="btn act" disabled=${!ready(item, values)} onClick=${saveEdit}>Correggi serie</button>
          </div>`
        : item.sets && isOver(items, sets) ? html`<div class="save">
            ${alone ? html`<button class="btn act" onClick=${() => setDialog('add')}>Aggiungi esercizio</button>` : html`<button class="btn act" onClick=${() => setDialog('finish')}>Termina allenamento</button>`}
            <button class="btn" disabled=${!ready(item, values)} onClick=${save}>Serie extra</button>
          </div>`
        : html`<div class="save">
            <button class="btn act" disabled=${!ready(item, values)} onClick=${save}>${lacks(item, values) ?? `Salva serie ${done.length + 1}`}</button>
            ${item.sets - done.length > 1 && ready(item, values) && html`<button class="btn" aria-label=${`Salva insieme le ${item.sets - done.length} serie rimaste`} onClick=${saveAll}>Tutte e ${item.sets - done.length}</button>`}
          </div>`}`}
      ${!item && html`<button class="btn act" onClick=${() => setDialog('add')}>Aggiungi esercizio</button>`}
    </div>

    ${dialog === 'finish' && html`<${Finish} workout=${workout} total=${total} onClose=${() => setDialog(null)} />`}
    ${dialog === 'add' && html`<${AddExercise} state=${state} refresh=${refresh} items=${items} uid=${workout.uid} onFound=${(i) => { setDialog(null); choose(i) }} onClose=${() => setDialog(null)}
      ways=${pending ? [['Aggiungi in fondo', (i) => add(i, false)], ['Esegui ora', (i) => add(i, true)]] : [['Aggiungi', (i) => add(i, true)]]} />`}
    ${dialog === 'change' && html`<${ChangeExercise} item=${item} uid=${workout.uid} onSave=${change} onRemove=${done.length ? null : takeAway} onClose=${() => setDialog(null)} />`}
  </main>`
}

/** What is still missing to save a set, null when nothing is. The most is the one of the server. */
export function lacks(item, { weight, reps }) {
  if (!(reps > 0 && reps <= 3600)) return item.timed ? 'Inserisci i secondi' : 'Inserisci le ripetizioni'
  return (weight > 0 || item.equipment === 'corpo' || item.timed) && !(weight > 1000) ? null : 'Inserisci il peso'
}
const ready = (item, values) => !lacks(item, values)

/** The declared attempt: the number to load, bigger than anything else. */
function Attempt({ item, items, done, editing, values, setValues, onChange }) {
  const free = isBodyweight(item, values.weight)
  const kg = html`<${NumberInput} fit value=${values.weight} onChange=${(weight) => setValues({ ...values, weight })} aria-label=${`${weightLabel(item)} in kg`} placeholder="0" />`
  const reps = html`<${NumberInput} fit whole value=${values.reps} onChange=${(n) => setValues({ ...values, reps: n })} aria-label=${item.timed ? 'Secondi' : 'Ripetizioni'} placeholder="0" />`
  const extra = !editing && item.sets && done >= item.sets
  const turn = group(items, item)
  const partner = turn.length > 1 && turn[(turn.indexOf(item) + 1) % turn.length]
  const then = [item.hold && `isohold: ${item.hold} s in contrazione a ogni ripetizione`, afterwards(item, values.weight), partner && `alternato con ${partner.label}`].filter(Boolean).join(', ')
  const why = editing ? 'Modifica i valori o elimina la serie.'
    : [item.notes && `${item.notes[0].toUpperCase()}${item.notes.slice(1)}.`, done ? item.followed && lastTime(item) : item.suggestion.reason].filter(Boolean).join(' ')
  return html`<section class="attempt">
    ${onChange && html`<button class="square" aria-label=${`Modifica ${item.label}`} onClick=${onChange}><${Icon} name="pencil-simple" /></button>`}
    <${Title} key=${item.key} item=${item} />
    <p class="step">${editing ? `Correggi la serie ${editing}` : extra ? `Serie ${done + 1}, extra` : `Serie ${done + 1}${item.sets ? ` di ${item.sets}` : ''}`}<span>${target(item)}</span></p>
    <div class="declared" data-long=${free ? 2 : num(values.weight ?? 0).length}>
      ${free
        ? html`<span class="huge">${reps}<i>${item.timed ? 's' : 'rip.'}</i></span><span class="side">corpo libero</span>`
        : html`<span class="huge">${kg}<i>${unit(item)}</i></span><span class="side"><i>×</i>${reps}${item.timed && html`<i>s</i>`}</span>`}
    </div>
    ${then && html`<p class="then">${then[0].toUpperCase()}${then.slice(1)}</p>`}
    ${why && html`<p class="why">${why}</p>`}
  </section>`
}

/** The name on the sheet; a tap on it shows the standard exercise behind. */
function Title({ item }) {
  const [open, setOpen] = useState(false)
  return html`<h2><button type="button" aria-expanded=${open} onClick=${() => setOpen(!open)}>${item.label}</button></h2>
    ${open && html`<p class="standard">${item.name}</p>`}`
}

function lastTime({ last: { sets, date } }) {
  const same = sets.every((s) => s.weight === sets[0].weight)
  const text = same
    ? `${sets[0].weight ? `${num(sets[0].weight)} kg × ` : ''}${sets.map((s) => s.reps).join(', ')}`
    : sets.map((s) => `${num(s.weight)} × ${s.reps}`).join(', ')
  return `Ultima volta, ${ago(date)}: ${text}`
}

/** shown: { key } of an exercise that has just been added, or moved. */
function Board({ items, sets, current, editing, values, fresh, shown, onSelect, onEdit, onMove }) {
  const width = (i) => {
    const done = setsOf(i, sets).length
    return Math.max(i.sets ?? 0, done + (i === current && !editing && done >= (i.sets ?? 0) ? 1 : 0))
  }
  const columns = columnsFor(items.map(width))
  const table = useRef(null)
  const see = (row, block) => row?.scrollIntoView({ block, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  // The exercise can change by itself after a set: keep its row in sight.
  useEffect(() => see(table.current.querySelector('tr.on'), 'center'), [current?.key])
  useEffect(() => { if (shown) see(table.current.querySelector(`[data-key="${CSS.escape(shown.key)}"]`), 'nearest') }, [shown])

  return html`<table ref=${table} class="board attempts moves" data-rows data-columns=${columns}><${Head} columns=${columns} />
    <${Turns} items=${items} onMove=${onMove} row=${(item, bars) => {
      const done = setsOf(item, sets)
      const name = html`${bars}<button class="name" data-key=${item.key} aria-current=${item === current ? 'true' : undefined} onClick=${() => onSelect(item)}>${item.label}${how(item, items) && html`<small>${how(item, items)}</small>`}</button>`
      return html`<${Lines} key=${item.key} columns=${columns} cells=${Array.from({ length: width(item) }, (_, n) => cell(item, done, n))} name=${name} class=${item === current ? 'on' : ''} />`
    }} />
  </table>`

  function cell(item, done, n) {
    const set = done[n]
    if (set) return html`<${DoneSet} key=${set.uid} item=${item} set=${set} n=${n} state=${editing?.uid === set.uid ? 'editing' : set.uid === fresh ? 'fresh' : ''} onOpen=${() => onEdit(item, set)} />`
    const isNext = item === current && n === done.length && !editing
    const { weights } = item.suggestion
    const weight = isNext ? values.weight : apart(item) ? weights[n] ?? weights.at(-1) : done.at(-1)?.weight ?? weights.at(-1)
    const reps = isNext ? values.reps : goal(item, n)?.max
    const free = isBodyweight(item, weight)
    const text = free ? reps : weight
    const below = free ? (text ? (item.timed ? 's' : 'rip.') : '') : isNext ? `×${values.reps ?? '-'}` : aim(item, n)
    return html`<td key=${`plan-${n}`} class=${isNext ? 'next' : 'plan'}><span>${text ? num(text) : '-'}${below && html`<small>${below}</small>`}</span></td>`
  }
}

export const weightLabel = (item) => (item.equipment === 'corpo' ? 'Zavorra' : item.perSide ? 'Peso per lato' : item.equipment === 'manubri' ? 'Peso di un manubrio' : 'Peso')

function Controls({ item, values, setValues }) {
  const weight = values.weight ?? 0
  const up = item.step ?? stepFor(item.equipment, weight)
  const down = item.step ?? stepFor(item.equipment, weight - 0.01)
  const setWeight = (kg) => setValues({ ...values, weight: Math.max(0, Math.round(kg * 100) / 100) })
  // An empty barbell weighs 20 kg: the first tap on + goes there.
  const first = weight === 0 && item.equipment === 'bilanciere' && !item.perSide ? 20 : weight + up
  const setReps = (n) => setValues({ ...values, reps: Math.max(1, n) })
  const { label: counts, by: jump, names: [fewer, more] } = counted(item.timed)
  return html`<div class="controls">
    <div role="group" aria-label=${weightLabel(item)}><span>${weightLabel(item)}</span>
      <button class="btn" aria-label=${`Togli ${num(down)} kg`} disabled=${weight <= 0} onClick=${() => setWeight(weight - down)}><${Icon} name="minus" /></button>
      <button class="btn" aria-label=${`Aggiungi ${num(up)} kg`} onClick=${() => setWeight(first)}><${Icon} name="plus" /></button></div>
    <div role="group" aria-label=${counts}><span>${counts}</span>
      <button class="btn" aria-label=${fewer} disabled=${(values.reps ?? 0) <= 1} onClick=${() => setReps((values.reps ?? 0) - jump)}><${Icon} name="minus" /></button>
      <button class="btn" aria-label=${more} onClick=${() => setReps((values.reps ?? 0) + jump)}><${Icon} name="plus" /></button></div>
  </div>`
}

/** Three referee lights for the last set and the clock to the next one. */
function Clock({ state: { rest, left, change }, verdict }) {
  if (!rest) return null
  const over = left === 0
  return html`<div class=${`clock ${over ? 'over' : ''}`}>
    ${verdict && html`<span key=${verdict.uid} class=${`lights ${verdict.good ? 'good' : 'bad'}`} role="img" aria-label=${verdict.good ? 'Serie valida' : 'Serie sotto le ripetizioni'}><i></i><i></i><i></i></span>`}
    <p role="timer">${over ? 'Recupero finito' : html`<span>Recupero</span> <b>${clock(left)}</b>`}</p>
    ${!over && html`<button class="link" onClick=${() => change({ ...rest, until: rest.until + 30_000 })}>+30 s</button>`}
    <button class="link" onClick=${() => change(null)}>${over ? 'Chiudi' : 'Salta'}</button>
  </div>`
}

/** Minutes from the start to the last set. */
export const lasted = ({ startedAt, sets }) => Math.max(1, Math.round((Math.max(...sets.map((s) => new Date(s.at))) - new Date(startedAt)) / 60_000))
export const volumeOf = (sets) => sets.reduce((n, s) => n + (s.timed ? 0 : s.weight * s.reps), 0)

function Finish({ workout, total, onClose }) {
  const { uid, sets } = workout
  const volume = volumeOf(sets)
  function end() {
    localStorage.removeItem(`rest-${uid}`)
    remind(null)
    workouts.finish(workout)
    if (sets.length) go(`#/progressi/seduta/${uid}`)
  }
  return html`<${Dialog} title="Terminare l’allenamento?" onClose=${onClose}>
    ${sets.length
      ? html`<p>${plural(sets.length, 'serie', 'serie')}${total > sets.length ? ` su ${total}` : ''}, ${plural(lasted(workout), 'minuto', 'minuti')}${volume ? `, volume ${big(volume)} kg` : ''}.</p>`
      : html`<p>Nessuna serie salvata. L’allenamento non verrà registrato.</p>`}
    <div class="pair"><button class="btn" onClick=${onClose}>Continua</button>
      <button class="btn act" onClick=${end}>Termina</button></div>
  <//>`
}
