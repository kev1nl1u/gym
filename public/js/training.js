import {
  html, useEffect, useRef, useState, api, Icon, ErrorNote, Loading, Dialog, NumberInput, Top, Named,
  useLoad, useAction, useWakeLock, num, big, ago, clock, plural, goal, held, lighter, stepFor, target, targetParts, isBodyweight,
} from './ui.js'
import { Drafts, PlanSource } from './plans.js'
import { clearReminders, remind } from './push.js'
import { ExerciseSearch } from './exercises.js'

const DEFAULT_REST = 90
const MAX_COLUMNS = 5

export function Training({ state, refresh }) {
  if (state.open) return html`<${Workout} key=${state.open} id=${state.open} state=${state} refresh=${refresh} />`
  if (state.plan) return html`<${Days} state=${state} refresh=${refresh} />`
  return html`<main class="page"><${Top} title="Carica la scheda" /><${PlanSource} /><${Drafts} state=${state} refresh=${refresh} /><${FreeStart} refresh=${refresh} /></main>`
}

function FreeStart({ refresh }) {
  const { busy, error, run } = useAction()
  return html`<p class="aside"><button class="link" disabled=${busy} onClick=${() => run(async () => { await api('POST', 'workouts', {}); await refresh() })}>Allenamento libero</button></p>
    <${ErrorNote}>${error}<//>`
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

function Days({ state, refresh }) {
  // Abs and warm-ups after the days that take turns, wherever they are on the sheet.
  const days = [...state.plan.days].sort((a, b) => isExtra(a) - isExtra(b))
  const next = nextDay(days, state.lastByDay)
  const [id, setId] = useState(next.id)
  const chosen = days.find((d) => d.id === id) ?? next
  const { data, error, reload } = useLoad(() => api('GET', `days/${chosen.id}`), [chosen.id])
  const start = useAction()
  const [short, title] = splitName(chosen.name)
  const last = state.lastByDay[chosen.id]
  // Long names do not fit side by side: the chosen day is never cut.
  const bar = useRef(null)
  useEffect(() => bar.current.querySelector('[aria-pressed="true"]').scrollIntoView({ block: 'nearest', inline: 'nearest' }), [chosen.id])

  return html`<main class="session">
    <nav class="days" ref=${bar} aria-label="Giorni della scheda">${days.map((d) => html`
      <button key=${d.id} class=${d.todo ? 'unsure' : ''} aria-pressed=${d === chosen} onClick=${() => setId(d.id)}>${splitName(d.name)[0]}${d.todo && html`<span class="sr">, da definire</span>`}</button>`)}</nav>
    <section class="lead">
      <h1>${title || short}</h1>
      <p>${chosen === next && 'In programma. '}${chosen.todo && html`<span class="unsure">Da definire. </span>`}${last ? `Ultima volta: ${ago(last)}.` : !chosen.todo && 'Mai eseguito.'}</p>
    </section>
    <div class="scroll">
      <${ErrorNote} retry=${reload}>${error}<//>
      ${!data && !error && html`<${Loading} />`}
      ${data && html`<${DayBoard} items=${data.items} />`}
      <${FreeStart} refresh=${refresh} />
    </div>
    <div class="dock">
      <${ErrorNote}>${start.error}<//>
      <button class="btn act" disabled=${start.busy} onClick=${() => start.run(async () => {
        await api('POST', 'workouts', { dayId: chosen.id })
        await refresh()
      })}>Inizia allenamento</button>
    </div>
  </main>`
}

const unit = (item) => (item.perSide ? 'kg/lato' : 'kg')

/** The day before starting it, laid out like the board of the workout: the weight to load in every set. */
function DayBoard({ items }) {
  const columns = Math.min(MAX_COLUMNS, Math.max(3, ...items.map((i) => i.sets ?? 1)))
  return html`<table class="board attempts" data-columns=${columns}>
    <thead><tr><th scope="col">Esercizio</th>${Array.from({ length: columns }, (_, n) => html`<th scope="col" key=${n}><span class="sr">Serie </span>${n + 1}</th>`)}</tr></thead>
    <tbody>${items.map((item) => {
      const { weights } = item.suggestion
      const cells = Array.from({ length: item.sets ?? 1 }, (_, n) => {
        const weight = weights[n] ?? weights.at(-1)
        const free = isBodyweight(item, weight)
        const text = free ? goal(item, n)?.max : weight
        const below = free && text ? (item.timed ? 's' : 'rip.') : aim(item, n)
        return html`<td key=${n} class="due"><span>${text ? num(text) : '-'}${below && html`<small>${below}</small>`}</span></td>`
      })
      return inLines(cells, columns).map((line, n, lines) => html`<tr key=${`${item.key}-${n}`}>
        ${n === 0 && html`<th scope="row" rowspan=${lines.length}><${Named} item=${item}>${[how(item, items), item.perSide && 'kg per lato'].filter(Boolean).join(', ')}<//></th>`}
        ${line}${blanks(columns - line.length)}</tr>`)
    })}</tbody>
  </table>`
}

/** More sets than columns: they continue on the next line, under the same numbers. */
const inLines = (cells, columns) => Array.from({ length: Math.max(1, Math.ceil(cells.length / columns)) }, (_, n) => cells.slice(n * columns, (n + 1) * columns))
const blanks = (count) => Array.from({ length: count }, (_, k) => html`<td key=${`empty-${k}`}></td>`)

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

/** Exercises done in turn, one set each: the run of linked ones around `item`. */
function group(items, item) {
  let from = items.indexOf(item)
  let to = from
  while (from > 0 && items[from - 1].linked) from--
  while (items[to].linked && to < items.length - 1) to++
  return items.slice(from, to + 1)
}

// `key`: exercise and name, because a sheet can have the same exercise under two names.
const setsOf = (item, sets) => sets.filter((s) => s.key === item.key)
const missing = (item, sets) => setsOf(item, sets).length < (item.sets ?? 1)
/** Every set asked by the sheet is done. Exercises added on the way have no number of sets: they never end by themselves. */
const isOver = (items, sets) => items.some((i) => i.sets) && items.every((i) => !i.sets || !missing(i, sets))
const short = (item, set, n) => set.reps < (goal(item, n)?.min ?? 0)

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

// Sets the server does not have yet survive a closed page: they are sent again when the workout is opened.
const unsent = {
  key: (id) => `sets-${id}`,
  read: (id) => { try { return JSON.parse(localStorage.getItem(unsent.key(id))) ?? [] } catch { return [] } },
  keep: (id, list) => (list.length ? localStorage.setItem(unsent.key(id), JSON.stringify(list)) : localStorage.removeItem(unsent.key(id))),
}

async function openWorkout(id) {
  for (const set of unsent.read(id)) {
    // Refused by the server: it would never go through.
    await api('POST', `workouts/${id}/sets`, set).catch((err) => { if (err.offline) throw err })
  }
  unsent.keep(id, [])
  return api('GET', `workouts/${id}`)
}

function Workout({ id, state, refresh }) {
  const { data, error, reload } = useLoad(() => openWorkout(id), [id])
  if (!data) {
    return html`<main class="page"><${Top} title="Allenamento" /><${ErrorNote} retry=${reload}>${error}<//>${!error && html`<${Loading} />`}</main>`
  }
  return html`<${Session} workout=${data} state=${state} refresh=${refresh} />`
}

function Session({ workout, state, refresh }) {
  const [info, setInfo] = useState({ name: workout.name, days: workout.days })
  const [items, setItems] = useState(workout.items)
  // Sets saved on the server have an `id`; the others are on their way or failed.
  const [sets, setSets] = useState(() => workout.sets.map((s) => ({ ...s, uid: `saved-${s.id}` })))
  const [currentKey, setCurrentKey] = useState(() => (items.find((i) => missing(i, sets)) ?? items[0])?.key)
  const [values, setValues] = useState(() => (items.length ? proposal(items.find((i) => i.key === currentKey), sets) : null))
  const [editing, setEditing] = useState(null)
  const [verdict, setVerdict] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [message, setMessage] = useState('')
  const clockState = useRest(workout.id)
  const change = useAction()
  useEffect(() => unsent.keep(workout.id, sets.filter((s) => !s.id).map(({ failed: _, ...s }) => s)), [sets])
  // The clock stays readable from the bench.
  useWakeLock()

  const item = items.find((i) => i.key === currentKey)
  const done = item ? setsOf(item, sets) : []
  const failed = sets.filter((s) => s.failed)
  const blocks = (state.plan?.days ?? []).filter((d) => isExtra(d) && !info.days.includes(d.id))

  function select(next, list = sets) {
    setEditing(null)
    change.setError(null)
    setCurrentKey(next.key)
    setValues(proposal(next, list))
  }

  async function send(set) {
    setSets((list) => list.map((s) => (s.uid === set.uid ? { ...s, failed: null } : s)))
    try {
      const { id } = await api('POST', `workouts/${workout.id}/sets`, set)
      setSets((list) => list.map((s) => (s.uid === set.uid ? { ...s, id } : s)))
    } catch (err) {
      setSets((list) => list.map((s) => (s.uid === set.uid ? { ...s, failed: err.message } : s)))
    }
  }

  function save() {
    const set = { uid: crypto.randomUUID(), key: item.key, exerciseId: item.exerciseId, label: item.label, weight: values.weight ?? 0, reps: values.reps, timed: item.timed, perSide: item.perSide }
    const list = [...sets, set]
    const good = !short(item, set, done.length)
    setSets(list)
    setVerdict({ uid: set.uid, good })
    const next = following(items, item, list)
    setMessage(`Serie ${done.length + 1} salvata${good ? '' : ', sotto le ripetizioni previste'}. ${next.item !== item ? `Ora ${next.item.label}.` : ''}`)
    const last = ends(list)
    clockState.change(next.rest && !last ? { until: Date.now() + (item.rest ?? DEFAULT_REST) * 1000, next: ahead(next.item, list) } : null)
    send(set)
    select(next.item, list)
    if (last) setDialog('finish')
  }

  /** Whether the sheet is done with these sets, and was not before. */
  const ends = (list) => isOver(items, list) && !isOver(items, sets)

  /** One tap for the whole exercise, when the sets were done without stopping to record them. */
  async function saveAll() {
    const made = Array.from({ length: item.sets - done.length }, (_, k) => {
      const n = done.length + k
      return {
        uid: crypto.randomUUID(), key: item.key, exerciseId: item.exerciseId, label: item.label, timed: item.timed, perSide: item.perSide,
        weight: (k && apart(item) ? item.suggestion.weights[n] ?? item.suggestion.weights.at(-1) : null) ?? values.weight ?? 0,
        reps: (k ? goal(item, n)?.max : null) ?? values.reps,
      }
    })
    const list = [...sets, ...made]
    setSets(list)
    setVerdict(null)
    const next = following(items, item, list)
    setMessage(`${made.length} serie salvate. ${next.item !== item ? `Ora ${next.item.label}.` : ''}`)
    clockState.change(null)
    select(next.item, list)
    if (ends(list)) setDialog('finish')
    // One after the other: the order of the sets is the order they arrive in.
    for (const set of made) await send(set)
  }

  const saveEdit = () => change.run(async () => {
    const edited = { weight: values.weight ?? 0, reps: values.reps, timed: item.timed }
    await api('PUT', `sets/${editing.id}`, edited)
    const list = sets.map((s) => (s.uid === editing.uid ? { ...s, ...edited } : s))
    setSets(list)
    select(item, list)
  })
  const removeEdit = () => change.run(async () => {
    await api('DELETE', `sets/${editing.id}`)
    const list = sets.filter((s) => s.uid !== editing.uid)
    setSets(list)
    select(item, list)
  })

  function edit(owner, set) {
    if (set.failed) return send(set)
    if (!set.id) return
    setCurrentKey(owner.key)
    setEditing(set)
    setValues({ weight: set.weight, reps: set.reps })
  }

  function add({ exercise, label }) {
    setDialog(null)
    const known = items.find((i) => i.key === `${exercise.id}|${label}`)
    if (known) return select(known)
    change.run(async () => {
      const added = await api('GET', `exercises/${exercise.id}/suggestion?workout=${workout.id}&label=${encodeURIComponent(label)}`)
      setItems((list) => [...list, added])
      select(added)
    })
  }

  const addBlock = (d) => change.run(async () => {
    const updated = await api('POST', `workouts/${workout.id}/days`, { dayId: d.id })
    setInfo({ name: updated.name, days: updated.days })
    const added = updated.items.filter((i) => !items.some((x) => x.key === i.key))
    setItems((list) => [...list, ...added])
    if (!item && added.length) select(added[0])
  })

  const total = items.reduce((n, i) => n + (i.sets ?? 0), 0)
  return html`<main class="session live">
    <header class="top slim">
      <h1>${info.name}</h1>
      <button class="link" onClick=${() => setDialog('finish')}>Termina</button>
    </header>

    ${item ? html`<${Attempt} item=${item} items=${items} done=${done.length} editing=${editing ? done.findIndex((s) => s.uid === editing.uid) + 1 : 0} values=${values} setValues=${setValues} />`
      : html`<section class="lead"><h1>Seleziona un esercizio</h1><p>Peso proposto in base alle ultime sedute.</p></section>`}

    <div class="scroll">
      ${items.length > 0 && html`<${Board} items=${items} sets=${sets} current=${item} editing=${editing} values=${values} fresh=${verdict?.uid} onSelect=${select} onEdit=${edit} />`}
      <p class="aside">
        ${blocks.map((d) => html`<button key=${d.id} class="link" disabled=${change.busy} onClick=${() => addBlock(d)}><${Icon} name="plus" />${d.name}</button>`)}
        <button class="link" onClick=${() => setDialog('add')}><${Icon} name="plus" />Aggiungi esercizio</button></p>
    </div>

    <div class="dock">
      <p class="sr" role="status">${message}</p>
      <${ErrorNote} retry=${failed.length > 0 && (() => failed.forEach(send))}>${failed.length > 0 && `${plural(failed.length, 'serie non salvata', 'serie non salvate')}. ${failed[0].failed}`}<//>
      <${ErrorNote}>${change.error}<//>
      <${Clock} state=${clockState} verdict=${verdict} />
      ${item && html`<${Controls} item=${item} values=${values} setValues=${setValues} />
        ${editing ? html`<div class="pair">
            <button class="btn danger" disabled=${change.busy} onClick=${removeEdit}>Elimina serie</button>
            <button class="btn act" disabled=${change.busy || !ready(item, values)} onClick=${saveEdit}>Correggi serie</button>
          </div>`
        : item.sets && isOver(items, sets) ? html`<div class="save">
            <button class="btn act" onClick=${() => setDialog('finish')}>Termina allenamento</button>
            <button class="btn" disabled=${!ready(item, values)} onClick=${save}>Serie extra</button>
          </div>`
        : html`<div class="save">
            <button class="btn act" disabled=${!ready(item, values)} onClick=${save}>${ready(item, values) ? `Salva serie ${done.length + 1}` : 'Inserisci il peso'}</button>
            ${item.sets - done.length > 1 && ready(item, values) && html`<button class="btn" aria-label=${`Salva insieme le ${item.sets - done.length} serie rimaste`} onClick=${saveAll}>Tutte e ${item.sets - done.length}</button>`}
          </div>`}`}
      ${!item && html`<button class="btn act" onClick=${() => setDialog('add')}>Seleziona esercizio</button>`}
    </div>

    ${dialog === 'finish' && html`<${Finish} workout=${workout} sets=${sets} total=${total} onClose=${() => setDialog(null)} refresh=${refresh} />`}
    ${dialog === 'add' && html`<${ExerciseSearch} title="Aggiungi esercizio" state=${state} refresh=${refresh} onPick=${add} onClose=${() => setDialog(null)} />`}
  </main>`
}

const ready = (item, { weight, reps }) => reps > 0 && (weight > 0 || item.equipment === 'corpo' || item.timed)

/** The declared attempt: the number to load, bigger than anything else. */
function Attempt({ item, items, done, editing, values, setValues }) {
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

function Board({ items, sets, current, editing, values, fresh, onSelect, onEdit }) {
  const width = (i) => {
    const done = setsOf(i, sets).length
    return Math.max(i.sets ?? 0, done + (i === current && !editing && done >= (i.sets ?? 0) ? 1 : 0))
  }
  const columns = Math.min(MAX_COLUMNS, Math.max(3, ...items.map(width)))
  const table = useRef(null)
  // The exercise can change by itself after a set: keep its row in sight.
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    table.current.querySelector('tr.on')?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' })
  }, [current?.key])

  return html`<table ref=${table} class="board attempts" data-columns=${columns}>
    <thead><tr><th scope="col">Esercizio</th>${Array.from({ length: columns }, (_, n) => html`<th scope="col" key=${n}><span class="sr">Serie </span>${n + 1}</th>`)}</tr></thead>
    <tbody>${items.map((item) => {
      const done = setsOf(item, sets)
      const cells = Array.from({ length: width(item) }, (_, n) => cell(item, done, n))
      const lines = inLines(cells, columns)
      return lines.map((line, n) => html`<tr key=${`${item.key}-${n}`} class=${item === current ? 'on' : ''}>
        ${n === 0 && html`<th scope="row" rowspan=${lines.length}><button class="name" aria-current=${item === current ? 'true' : undefined} onClick=${() => onSelect(item)}>${item.label}${how(item, items) && html`<small>${how(item, items)}</small>`}</button></th>`}
        ${line}${blanks(columns - line.length)}
      </tr>`)
    })}</tbody>
  </table>`

  function cell(item, done, n) {
    const set = done[n]
    if (set) {
      const free = isBodyweight(item, set.weight)
      const missed = short(item, set, n)
      const label = `Serie ${n + 1}: ${free ? '' : `${num(set.weight)} kg per `}${set.reps} ${item.timed ? 'secondi' : 'ripetizioni'}${missed ? ', sotto le previste' : ''}. ${set.failed ? 'Non salvata, riprova' : 'Correggi'}`
      return html`<td key=${set.uid} class=${`done ${missed ? 'miss' : ''} ${set.uid === fresh ? 'fresh' : ''} ${editing?.uid === set.uid ? 'editing' : ''}`}>
        <button aria-label=${label} onClick=${() => onEdit(item, set)}>${set.failed ? html`<${Icon} name="warning" />` : html`<b>${num(free ? set.reps : set.weight)}</b>`}<small>${free ? (item.timed ? 's' : 'rip.') : `×${set.reps}`}</small></button></td>`
    }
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

const weightLabel = (item) => (item.equipment === 'corpo' ? 'Zavorra' : item.perSide ? 'Peso per lato' : item.equipment === 'manubri' ? 'Peso di un manubrio' : 'Peso')

function Controls({ item, values, setValues }) {
  const weight = values.weight ?? 0
  const up = item.step ?? stepFor(item.equipment, weight)
  const down = item.step ?? stepFor(item.equipment, weight - 0.01)
  const setWeight = (kg) => setValues({ ...values, weight: Math.max(0, Math.round(kg * 100) / 100) })
  // An empty barbell weighs 20 kg: the first tap on + goes there.
  const first = weight === 0 && item.equipment === 'bilanciere' && !item.perSide ? 20 : weight + up
  const jump = item.timed ? 5 : 1
  const setReps = (n) => setValues({ ...values, reps: Math.max(1, n) })
  const counts = item.timed ? 'Secondi' : 'Ripetizioni'
  return html`<div class="controls">
    <div role="group" aria-label=${weightLabel(item)}><span>${weightLabel(item)}</span>
      <button class="btn" aria-label=${`Togli ${num(down)} kg`} disabled=${weight <= 0} onClick=${() => setWeight(weight - down)}><${Icon} name="minus" /></button>
      <button class="btn" aria-label=${`Aggiungi ${num(up)} kg`} onClick=${() => setWeight(first)}><${Icon} name="plus" /></button></div>
    <div role="group" aria-label=${counts}><span>${counts}</span>
      <button class="btn" aria-label=${item.timed ? 'Togli 5 secondi' : 'Togli una ripetizione'} disabled=${(values.reps ?? 0) <= 1} onClick=${() => setReps((values.reps ?? 0) - jump)}><${Icon} name="minus" /></button>
      <button class="btn" aria-label=${item.timed ? 'Aggiungi 5 secondi' : 'Aggiungi una ripetizione'} onClick=${() => setReps((values.reps ?? 0) + jump)}><${Icon} name="plus" /></button></div>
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

function Finish({ workout, sets, total, onClose, refresh }) {
  const { busy, error, run } = useAction()
  // The last ones can still be on their way: they are waited for.
  const lost = sets.filter((s) => s.failed).length
  const waiting = sets.some((s) => !s.id && !s.failed)
  const saved = sets.filter((s) => !s.failed)
  const volume = saved.reduce((n, s) => n + (s.timed ? 0 : s.weight * s.reps), 0)
  const minutes = Math.max(1, Math.round((Date.now() - new Date(workout.started_at)) / 60_000))
  return html`<${Dialog} title="Terminare l’allenamento?" onClose=${onClose}>
    ${saved.length
      ? html`<p>${plural(saved.length, 'serie', 'serie')}${total > saved.length ? ` su ${total}` : ''}, ${plural(minutes, 'minuto', 'minuti')}${volume ? `, volume ${big(volume)} kg` : ''}.</p>`
      : html`<p>Nessuna serie salvata. L’allenamento non verrà registrato.</p>`}
    ${lost > 0 && html`<p>${plural(lost, 'serie non salvata andrà persa', 'serie non salvate andranno perse')}.</p>`}
    <${ErrorNote}>${error}<//>
    <div class="pair"><button class="btn" onClick=${onClose}>Continua</button>
      <button class="btn act" disabled=${busy || waiting} onClick=${() => run(async () => {
        await api('POST', `workouts/${workout.id}/finish`, {})
        localStorage.removeItem(`rest-${workout.id}`)
        remind(null)
        unsent.keep(workout.id, [])
        await refresh()
        if (saved.length) location.hash = `#/progressi/seduta/${workout.id}`
      })}>Termina</button></div>
  <//>`
}
