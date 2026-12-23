import {
  html, sameName, useMemo, useRef, useState, api, Icon, ErrorNote, Loading, Dialog, Top, Field, Choice, Named,
  useLoad, useAction, useScrollBack, comeBack, leave, num, big, day, plural,
} from './ui.js'
import { ExerciseSearch } from './exercises.js'
import { LineChart } from './chart.js'
import { Calculator, judged, onSheet } from './calculator.js'

const SECTIONS = [['', 'Esercizi', Exercises], ['storico', 'Storico', History], ['calcolatore', 'Calcolatore', Calculator]]

export function Progress({ state, refresh, path: [view, id, from] }) {
  if (view === 'seduta') return html`<${Session} key=${id} id=${id} back=${from ? '#/progressi' : '#/progressi/storico'} refresh=${refresh} />`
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
  // Every row opens the sheet it is from, at this exercise; a workout without a sheet opens as it is.
  const link = (w) => (w.planId ? `#/schede/${w.planId}/esercizio/${exercise.id}/progressi` : `#/progressi/seduta/${w.workoutId}/esercizi`)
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
        ${measures.length + guess.length > 0 && html`<${LineChart} measures=${measures} guess=${guess} unit=${weighted ? (data.perSide ? 'kg/lato' : 'kg') : timed ? 's' : 'rip.'} label=${exercise.name} />`}
        ${guess.length > 0 && html`<p class="hint"><${Icon} name="warning" /><span>Tratteggio: stima ${judged(data.guess, exercise.muscle)}.</span></p>`}
        ${weighted && html`<p class="hint">Carico massimo per una ripetizione, stimato da serie migliore e tecnica.</p>`}</section>
      <table class="board" ref=${table}><thead><tr><th scope="col">Seduta</th><th scope="col">Serie</th>${weighted && html`<th scope="col">Massimale</th>`}<th class="go"><span class="sr">Apri</span></th></tr></thead>
        <tbody>${guess.length > 0 && html`<tr class="opens" onClick=${() => { location.hash = '#/progressi/calcolatore' }}>
          <th scope="row"><a class="name" href="#/progressi/calcolatore">Oggi<small>stima</small></a></th>
          <td class=${`wide unsure ${data.guess.sets.length > 1 ? 'long' : ''}`}>${describe(data.guess.sets)}</td><td class="wide unsure"><b>${num(guess.at(-1).value)}</b></td><td class="go"><${Icon} name="caret-right" /></td></tr>`}
          ${[...sessions].reverse().map((w) => html`<tr key=${`${w.date}${w.plan ?? ''}${w.label}`} class="opens" onClick=${(e) => open(e, w)}>
          <th scope="row"><a class="name" href=${link(w)}>${day(w.date)}${!sameName(w.label, exercise.name) && html`<small>${w.label}</small>`}${w.plan && html`<small class="whole">${onSheet(w.plan)}</small>`}</a></th>
          <td class=${`wide ${w.sets.length > 1 ? 'long' : ''}`}>${describe(w.sets)}</td>${weighted && html`<td class="wide"><b>${w.max ? num(w.max) : '-'}</b></td>`}<td class="go"><${Icon} name="caret-right" /></td></tr>`)}</tbody></table>`}`
}

function History() {
  const { data, error, reload } = useLoad(() => api('GET', 'workouts'), [])
  if (error) return html`<${ErrorNote} retry=${reload}>${error}<//>`
  if (!data) return html`<${Loading} />`
  if (!data.length) return html`<p class="empty">Nessun allenamento registrato. <a href="#/">Vai all’allenamento</a></p>`
  return html`<ul class="rows">${data.map((w) => html`<li key=${w.id}><a href=${`#/progressi/seduta/${w.id}`}>
    <span>${w.name}<small>${day(w.date)}, ${duration(w.date, w.finished)}, ${plural(w.sets, 'serie', 'serie')}</small></span>
    ${w.volume > 0 && html`<b>${big(w.volume)} <small>kg</small></b>`}<${Icon} name="caret-right" /></a></li>`)}</ul>`
}

const duration = (from, to) => plural(Math.max(1, Math.round((new Date(to) - new Date(from)) / 60_000)), 'minuto', 'minuti')

function Session({ id, back, refresh }) {
  const { data: w, error, reload } = useLoad(() => api('GET', `workouts/${id}`), [id])
  const [confirm, setConfirm] = useState(false)
  const action = useAction()
  if (!w) return html`<main class="page"><${Top} title="Seduta" back=${back} /><${ErrorNote} retry=${reload}>${error}<//>${!error && html`<${Loading} />`}</main>`
  const done = w.items.map((i) => ({ ...i, sets: w.sets.filter((s) => s.key === i.key) })).filter((i) => i.sets.length)
  const volume = w.sets.reduce((n, s) => n + (s.timed ? 0 : s.weight * s.reps), 0)
  return html`<main class="page">
    <${Top} title=${w.name} back=${back}><button class="square" aria-label="Elimina allenamento" onClick=${() => setConfirm(true)}><${Icon} name="trash" /></button><//>
    <p class="summary">${[day(w.started_at), w.finished_at && duration(w.started_at, w.finished_at), plural(w.sets.length, 'serie', 'serie'), volume && `volume ${big(volume)} kg`].filter(Boolean).join(', ')}</p>
    <table class="board"><thead><tr><th scope="col">Esercizio</th><th scope="col">Serie</th></tr></thead>
      <tbody>${done.map((i) => html`<tr key=${i.key}><th scope="row"><span class="name"><${Named} item=${i}>${i.last ? `prima: ${describe(i.last.sets)}` : 'prima volta'}<//></span></th><td class="wide long"><b>${describe(i.sets)}</b></td></tr>`)}</tbody></table>
    ${confirm && html`<${Dialog} title="Eliminare l’allenamento?" onClose=${() => setConfirm(false)}>
      <p>Le serie verranno rimosse da storico e suggerimenti. Operazione irreversibile.</p>
      <${ErrorNote}>${action.error}<//>
      <div class="pair"><button class="btn" onClick=${() => setConfirm(false)}>Annulla</button>
        <button class="btn danger" disabled=${action.busy} onClick=${() => action.run(async () => { await api('DELETE', `workouts/${id}`); await refresh(); location.hash = '#/progressi/storico' })}>Elimina</button></div>
    <//>`}
  </main>`
}
