import {
  html, sameName, useEffect, useMemo, useRef, useState, api, Icon, ErrorNote, Loading, Dialog, Top, Field, Choice, Named, Stepper,
  useLoad, useAction, useScrollBack, comeBack, leave, num, big, counted, day, goal, plural, stepFor,
} from './ui.js'
import { addition, among, startOf, Work } from './added.js'
import { columnsFor, DoneSet, Head, Lines } from './board.js'
import { ExerciseSearch } from './exercises.js'
import { LineChart } from './chart.js'
import { Calculator, judged, onSheet } from './calculator.js'
import { PauseText } from './pauses.js'
import { lacks, volumeOf, weightLabel } from './training.js'
import { useWorkouts, workouts } from './workouts.js'

const SECTIONS = [['', 'Esercizi', Exercises], ['storico', 'Storico', History], ['calcolatore', 'Calcolatore', Calculator]]

export function Progress({ state, refresh, path: [view, id, from] }) {
  if (view === 'seduta') return html`<${Session} key=${id} uid=${id} back=${from ? '#/progressi' : '#/progressi/storico'} state=${state} refresh=${refresh} />`
  const [open, , Section] = SECTIONS.find(([name]) => name === view) ?? SECTIONS[0]
  return html`<main class="page">
    <${Top} title="Progressi" />
    <nav class="days" aria-label="Sezioni">${SECTIONS.map(([name, title]) => html`<a key=${name} href=${`#/progressi${name && `/${name}`}`} aria-current=${name === open ? 'page' : undefined}>${title}</a>`)}</nav>
    <${Section} key=${open} state=${state} />
  </main>`
}

const MONTHS = [['3', '3 mesi'], ['12', '1 anno'], ['0', 'Tutto']]
const sameWeight = (sets) => sets.every((s) => s.weight === sets[0].weight)
/** "60 kg × 8, 8, 7" or "60 × 8, 62,5 × 6", a weight never apart from its repetitions */
export const describe = (sets) => (sameWeight(sets)
  ? `${sets[0].weight ? `${num(sets[0].weight)}\u00a0kg\u00a0×\u00a0` : ''}${sets.map((s) => s.reps).join(', ')}${sets[0].timed ? ' s' : ''}`
  : sets.map((s) => `${num(s.weight)}\u00a0×\u00a0${s.reps}`).join(', '))

function Exercises({ state }) {
  const trained = useMemo(() => state.exercises.filter((e) => state.trained.includes(e.id)), [state])
  const [id, setId] = useState(() => Number(sessionStorage.getItem('exercise')) || state.trained[0])
  const exercise = trained.find((e) => e.id === id) ?? trained[0]
  const [before] = useState(() => comeBack('progressi'))
  const [chosen, setMonths] = useState(before?.months ?? null)
  const [label, setLabel] = useState(before?.label ?? '')
  const table = useRef(null)
  const [searching, setSearching] = useState(false)
  const { data, error, reload } = useLoad(() => (exercise ? api('GET', `exercises/${exercise.id}/history`) : Promise.resolve({ sessions: [] })), [exercise?.id])

  useScrollBack(table, before, Boolean(data))

  // The names it had on the sheets: all together, or one at a time.
  const names = (data?.sessions ?? []).map((s) => s.label)
  const labels = names.filter((l, i) => names.findIndex((x) => sameName(x, l)) === i)
  const all = (data?.sessions ?? []).filter((s) => !label || sameName(s.label, label))
  // Weighted exercises follow the estimated 1RM, the others the best repetitions.
  const weighted = all.some((w) => w.max > 0)
  const within = (months, list = all) => {
    const from = months === '0' ? 0 : new Date().setMonth(new Date().getMonth() - Number(months))
    return list.filter((w) => +new Date(w.date) >= from)
  }
  // At first the shortest period with something to compare: old sheets are months apart.
  const months = chosen ?? MONTHS.map(([m]) => m).find((m) => within(m).length > 2) ?? '0'
  const { sessions, measures, guess } = useMemo(() => {
    const list = within(months)
    // One point a day, the best: the same exercise can be there twice under two names.
    const best = new Map()
    for (const w of list) {
      const value = weighted ? w.max : w.reps
      const when = day(w.date)
      if (value > 0 && value > (best.get(when)?.value ?? 0)) best.set(when, { date: w.date, value, note: describe(w.sets) })
    }
    // From the last time to today, for one left while others went on. It is about the exercise, whatever its name was.
    const since = weighted && !label && data?.guess ? within(months, data.guess.points).map((p) => ({ date: p.date, value: p.max })) : []
    return { sessions: list, measures: [...best.values()], guess: since }
  }, [data, months, label])

  if (!exercise) return html`<p class="empty">Nessun dato disponibile. <a href="#/">Vai all’allenamento</a></p>`
  const timed = all.some((w) => w.sets.some((s) => s.timed))
  // The sessions, the latest first, with the pauses between them.
  const rows = withPauses(sessions, (w) => w.date, state.pauses)
  // Every row opens the sheet it is from, at this exercise; a workout without a sheet opens as it is.
  const link = (w) => (w.planId ? `#/schede/${w.planId}/esercizio/${exercise.id}/progressi` : `#/progressi/seduta/${w.workout}/esercizi`)
  function open(e, w) {
    leave('progressi', { months: chosen, label, top: table.current.closest('main').scrollTop })
    if (!e.target.closest('a')) location.hash = link(w)
  }
  return html`
    ${searching && html`<${ExerciseSearch} title="Esercizio" state=${state} only=${state.trained} create=${false} onClose=${() => setSearching(false)}
      onPick=${({ exercise: e }) => { setSearching(false); setLabel(''); setId(e.id); sessionStorage.setItem('exercise', e.id) }} />`}
    <div class="filters"><${Field} label="Esercizio"><button type="button" class="pick" onClick=${() => setSearching(true)}>${exercise.name}</button><//>
      ${labels.length > 1 && html`<${Choice} label="Nome sulla scheda" name="label" value=${label} options=${[['', 'Tutti'], ...labels.map((l) => [l, l])]} onChange=${setLabel} />`}
      <${Choice} label="Periodo" name="months" value=${months} options=${MONTHS} onChange=${setMonths} /></div>
    <${ErrorNote} retry=${reload}>${error}<//>
    ${!data && !error && html`<${Loading} />`}
    ${data && !sessions.length && !guess.length && html`<p class="empty">Nessuna seduta nel periodo.</p>`}
    ${sessions.length + guess.length > 0 && html`
      <section class="block"><h2>${weighted ? 'Massimale stimato' : timed ? 'Tempo migliore' : 'Ripetizioni migliori'}</h2>
        ${measures.length + guess.length > 0 && html`<${LineChart} measures=${measures} guess=${guess} pauses=${state.pauses} unit=${weighted ? (data.perSide ? 'kg/lato' : 'kg') : timed ? 's' : 'rip.'} label=${exercise.name} />`}
        ${guess.length > 0 && html`<p class="hint"><${Icon} name="warning" /><span>Tratteggio: stima ${judged(data.guess, exercise.muscle)}.</span></p>`}
        ${weighted && html`<p class="hint">Carico massimo per una ripetizione, stimato da serie migliore e tecnica.</p>`}</section>
      <table class="board" ref=${table}><thead><tr><th scope="col">Seduta</th><th scope="col">Serie</th>${weighted && html`<th scope="col">Massimale</th>`}<th class="go"><span class="sr">Apri</span></th></tr></thead>
        <tbody>${guess.length > 0 && html`<tr class="opens" onClick=${() => { location.hash = '#/progressi/calcolatore' }}>
          <th scope="row"><a class="name" href="#/progressi/calcolatore">Oggi<small>stima</small></a></th>
          <td class=${`wide unsure ${data.guess.sets.length > 1 ? 'long' : ''}`}>${describe(data.guess.sets)}</td><td class="wide unsure"><b>${num(guess.at(-1).value)}</b></td><td class="go"><${Icon} name="caret-right" /></td></tr>`}
          ${rows.map(([w, pause]) => (pause ? html`<tr key=${`pausa-${pause.id}`} class="gap"><th scope="row" colspan=${weighted ? 4 : 3}><${PauseText} pause=${pause} /></th></tr>` : html`<tr key=${`${w.date}${w.plan ?? ''}${w.label}`} class="opens" onClick=${(e) => open(e, w)}>
          <th scope="row"><a class="name" href=${link(w)}>${day(w.date)}${!sameName(w.label, exercise.name) && html`<small>${w.label}</small>`}${w.plan && html`<small class="whole">${onSheet(w.plan)}</small>`}</a></th>
          <td class=${`wide ${w.sets.length > 1 ? 'long' : ''}`}>${describe(w.sets)}</td>${weighted && html`<td class="wide"><b>${w.max ? num(w.max) : '-'}</b></td>`}<td class="go"><${Icon} name="caret-right" /></td></tr>`))}</tbody></table>`}`
}

/** A list, the latest first, with the pauses that came after its first: [[one], [null, pause], ...]. when(one): its date. */
function withPauses(list, when, pauses) {
  const first = list.map(when).sort()[0] ?? '9'
  return [...list.map((one) => [when(one), one]), ...pauses.filter((p) => p.endedOn > first).map((p) => [p.endedOn, null, p])]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0)).map(([, ...row]) => row)
}

function History({ state }) {
  const { data, error, reload } = useLoad(() => api('GET', 'workouts'), [])
  // The ones still to be sent too: once they are, the server knows more.
  const here = useWorkouts().filter((w) => w.finishedAt)
  const before = useRef(here.length)
  useEffect(() => {
    if (here.length < before.current) reload()
    before.current = here.length
  }, [here.length])
  if (!data && !here.length) return error ? html`<${ErrorNote} retry=${reload}>${error}<//>` : html`<${Loading} />`
  const list = [
    ...here.map((w) => ({ uid: w.uid, name: w.name, date: w.startedAt, finished: w.finishedAt, sets: w.sets.length, volume: volumeOf(w.sets), waits: w.sets.some((s) => s.refused) ? 'da correggere' : 'da inviare' })),
    ...(data ?? []).filter((w) => !here.some((x) => x.uid === w.uid)),
  ]
  if (!list.length) return html`<p class="empty">Nessun allenamento registrato. <a href="#/">Vai all’allenamento</a></p>`
  return html`<ul class="rows">${withPauses(list, (w) => w.date, state.pauses).map(([w, pause]) => (pause ? html`<li key=${`pausa-${pause.id}`} class="gap"><${PauseText} pause=${pause} /></li>` : html`<li key=${w.uid}><a href=${`#/progressi/seduta/${w.uid}`}>
    <span>${w.name}<small>${day(w.date)}, ${duration(w.date, w.finished)}, ${plural(w.sets, 'serie', 'serie')}${w.waits && html`, <span class="unsure">${w.waits}</span>`}</small></span>
    ${w.volume > 0 && html`<b>${big(w.volume)} <small>kg</small></b>`}<${Icon} name="caret-right" /></a></li>`))}</ul>`
}

const duration = (from, to) => plural(Math.max(1, Math.round((new Date(to) - new Date(from)) / 60_000)), 'minuto', 'minuti')

/** What an exercise was done with the time before; its weights can be on the sheet, from when there was no app. */
const timeBefore = ({ last, weights }) => (last ? `prima: ${describe(last.sets)}` : weights?.length ? `prima: ${weights.map(num).join(', ')} kg` : 'prima volta')

function Session({ uid, back, state, refresh }) {
  // What is still to be sent is only here.
  const { data: w, error, reload, setData } = useLoad(async () => workouts.find(uid) ?? api('GET', `workouts/${uid}`), [uid])
  const [confirm, setConfirm] = useState(false)
  const [open, setOpen] = useState(null) // the set to correct: { item, done, n }
  const [adding, setAdding] = useState(false)
  const action = useAction()
  if (!w) return html`<main class="page"><${Top} title="Seduta" back=${back} /><${ErrorNote} retry=${reload}>${error}<//>${!error && html`<${Loading} />`}</main>`
  const items = w.items.map((item) => ({ item, done: w.sets.filter((s) => s.key === item.key) })).filter((i) => i.done.length)
  const volume = volumeOf(w.sets)
  const columns = columnsFor(items.map((i) => i.done.length))
  /** next: the workout after a correction, that goes to the server by itself. */
  function show(next) {
    setOpen(null)
    if (next.sets.length) setData(next)
    else location.hash = '#/progressi/storico'
  }
  return html`<main class="page">
    <${Top} title=${w.name} back=${back}><button class="square" aria-label="Elimina allenamento" onClick=${() => setConfirm(true)}><${Icon} name="trash" /></button><//>
    <p class="summary">${[day(w.startedAt), w.finishedAt && duration(w.startedAt, w.finishedAt), plural(w.sets.length, 'serie', 'serie'), volume && `volume ${big(volume)} kg`].filter(Boolean).join(', ')}</p>
    <table class="board attempts" data-columns=${columns}><${Head} columns=${columns} />
      <tbody>${items.map(({ item, done }) => html`<${Lines} key=${item.key} columns=${columns} name=${html`<${Named} item=${item}>${timeBefore(item)}<//>`}
        cells=${done.map((set, n) => html`<${DoneSet} key=${set.uid} item=${item} set=${set} n=${n} onOpen=${() => setOpen({ item, done, n })} />`)} />`)}</tbody></table>
    <p class="hint">Tocca una serie per correggerla.</p>
    <p class="aside"><button class="link" onClick=${() => setAdding(true)}><${Icon} name="plus" />Aggiungi esercizio</button></p>
    ${adding && html`<${Forgotten} workout=${w} state=${state} refresh=${refresh} onClose=${() => setAdding(false)} onFound=${(one) => { setAdding(false); setOpen(one) }}
      onAdd=${(item, sets) => { setAdding(false); show(workouts.add(w.items.includes(item) ? w : workouts.arrange(w, [...w.items, item]), sets, w.finishedAt ?? undefined)) }} />`}
    ${open && html`<${Correction} ...${open} onClose=${() => setOpen(null)} onSave=${(set, values) => show(workouts.correct(w, set.uid, values))} onRemove=${(set) => show(workouts.drop(w, set.uid))}
      onAdd=${({ key, exerciseId, label, timed, perSide }, values) => show(workouts.add(w, [{ key, exerciseId, label, timed, perSide, ...values }], w.finishedAt ?? undefined))} />`}
    ${confirm && html`<${Dialog} title="Eliminare l’allenamento?" onClose=${() => setConfirm(false)}>
      <p>Le serie verranno rimosse da storico e suggerimenti. Operazione irreversibile.</p>
      <${ErrorNote}>${action.error}<//>
      <div class="pair"><button class="btn" onClick=${() => setConfirm(false)}>Annulla</button>
        <button class="btn danger" disabled=${action.busy} onClick=${() => action.run(async () => {
          // One that the server has never seen is only here.
          await workouts.flush()
          if (workouts.find(uid)?.known ?? true) await api('DELETE', `workouts/${uid}`)
          workouts.forget(uid)
          await refresh().catch(() => {})
          location.hash = '#/progressi/storico'
        })}>Elimina</button></div>
    <//>`}
  </main>`
}

/** An exercise done and not recorded, in a workout that is over. onFound: some sets of it are there, { item, done, n } for Correction; onAdd(item, sets). */
function Forgotten({ workout, state, refresh, onFound, onAdd, onClose }) {
  const [found, setFound] = useState(null) // { item, start }
  const [weight, setWeight] = useState(null)
  const looking = useAction()
  const pick = ({ exercise, label }) => looking.run(async () => {
    const there = among(workout.items, { exercise, label })
    const done = workout.sets.filter((s) => s.key === there?.key)
    if (done.length) return onFound({ item: there, done, n: done.length - 1 })
    const start = startOf(there ? { ...there, reps: goal(there)?.max } : exercise.usual)
    const item = there ?? await addition(exercise, label, start, workout.uid)
    setWeight(item.suggestion.weights[0] ?? null)
    setFound({ item, start })
  })
  if (!found) return html`<${ExerciseSearch} title="Aggiungi esercizio" state=${state} refresh=${refresh} error=${looking.error} onPick=${pick} onClose=${onClose} />`
  const { item, start } = found
  const step = (kg) => item.step ?? stepFor(item.equipment, kg)
  const [down, up] = [step((weight ?? 0) - 0.01), step(weight ?? 0)]
  return html`<${Work} label=${item.label} name=${item.name} equipment=${item.equipment} start=${start} onClose=${onClose}
    buttons=${({ sets, reps, timed }) => {
      const set = { key: item.key, exerciseId: item.exerciseId, label: item.label, timed, perSide: item.perSide, weight: weight ?? 0, reps }
      const wrong = !sets ? 'Inserisci le serie' : lacks({ ...item, timed }, set)
      return html`<button class="btn act" disabled=${Boolean(wrong)} onClick=${() => onAdd(item, Array.from({ length: sets }, () => set))}>${wrong ?? 'Aggiungi'}</button>`
    }}>
    <${Stepper} label=${`${weightLabel(item)}, kg`} names=${[`Togli ${num(down)} kg`, `Aggiungi ${num(up)} kg`]} by=${[down, up]} most=${1000} value=${weight} onChange=${setWeight} /><//>`
}

/** A set of a workout that is over, to put right; done: the ones of its exercise, n: which one. */
function Correction({ item, done, n, onSave, onRemove, onAdd, onClose }) {
  const [{ weight, reps }, setValues] = useState(done[n])
  const step = (kg) => item.step ?? stepFor(item.equipment, kg)
  const { by, ...what } = counted(item.timed)
  const [down, up] = [step((weight ?? 0) - 0.01), step(weight ?? 0)]
  const values = { weight: weight ?? 0, reps }
  const wrong = lacks(item, values)
  return html`<${Dialog} title=${item.label} onClose=${onClose}>
    <p>Serie ${n + 1} di ${done.length}</p>
    <div class="pair">
      <${Stepper} label=${`${weightLabel(item)}, kg`} names=${[`Togli ${num(down)} kg`, `Aggiungi ${num(up)} kg`]} by=${[down, up]} most=${1000} value=${weight} onChange=${(kg) => setValues({ weight: kg, reps })} />
      <${Stepper} ...${what} by=${[by, by]} least=${1} most=${3600} whole value=${reps} onChange=${(k) => setValues({ weight, reps: k })} /></div>
    <div class="pair"><button class="btn danger" onClick=${() => onRemove(done[n])}>Elimina serie</button>
      <button class="btn act" disabled=${Boolean(wrong)} onClick=${() => onSave(done[n], values)}>${wrong ?? 'Salva'}</button></div>
    <button class="link" disabled=${Boolean(wrong)} onClick=${() => onAdd(done[n], values)}><${Icon} name="plus" />Aggiungi un’altra serie così</button>
  <//>`
}
