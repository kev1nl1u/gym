import { html, useMemo, useState, api, Icon, ErrorNote, Dialog, Field, KindFields, Top, useAction } from './ui.js'
import { plain, searching } from './shared.js'

// The standard exercises: finding one by any of its names, adding and correcting them.

const FEW = 40 // rows drawn when the search opens, out of some hundreds: a phone would take a second for all of them

/** The exercise a name stands for, when it is written exactly like one of the known ones. What was associated by hand comes first. */
export function exactExercise(exercises, name) {
  const text = plain(name)
  if (!text) return null
  for (const names of [(e) => e.own, (e) => e.labels, (e) => [e.name, ...e.aliases]]) {
    const found = exercises.find((e) => names(e).some((l) => plain(l) === text))
    if (found) return found
  }
  return null
}

/** Names from the owner's sheets, then the standard list: [{ exercise, label, note }]. */
function findExercises(exercises, query) {
  const text = plain(query)
  const has = searching(query)
  const own = []
  const list = []
  for (const e of exercises) {
    const standard = has(`${e.name} ${e.muscle} ${e.exact}`)
    for (const label of e.labels) if (standard || has(`${label} ${e.name}`)) own.push({ exercise: e, label, note: e.name })
    const alias = standard ? null : [...e.own, ...e.aliases, ...e.sheets].find(has)
    if (standard || alias) list.push({ exercise: e, label: e.name, note: alias ? `anche “${alias}”` : e.muscle })
  }
  // The ones that begin like the search come first.
  const later = (r) => (plain(r.label).startsWith(text) ? 0 : 1)
  const byLabel = (a, b) => later(a) - later(b) || a.label.localeCompare(b.label, 'it')
  return { own: own.sort(byLabel), list: list.sort(byLabel) }
}

/** Search by the trainer's name, the standard one or its abbreviations. none: what to say without results; error: of what follows. onPick({ exercise, label }) */
export function ExerciseSearch({ state, refresh, title, only, none = 'Nessun risultato.', create = true, start = '', error, onPick, onClose }) {
  const [query, setQuery] = useState(start)
  const [most, setMost] = useState(FEW)
  const [form, setForm] = useState(null) // { exercise } to correct one, { name } to add one
  const exercises = only ? state.exercises.filter((e) => only.includes(e.id)) : state.exercises
  const { own, list } = useMemo(() => findExercises(exercises, query), [query, state.exercises])
  const name = query.trim()
  const isNew = name.length > 2 && !exactExercise(state.exercises, name)
  if (form) {
    return html`<${ExerciseForm} key="form" ...${form} state=${state} refresh=${refresh} onClose=${() => setForm(null)}
      onDone=${(made) => (form.exercise ? setForm(null) : onPick({ exercise: made, label: made.name }))} />`
  }
  const rows = (found) => html`<ul>${found.map((r) => html`<li key=${`${r.exercise.id}${r.label}`}><button class="pick-one" onClick=${() => onPick(r)}><span>${r.label}</span><small>${r.note}</small></button>
    ${create && html`<button class="square" aria-label=${`Modifica ${r.exercise.name}`} onClick=${() => setForm({ exercise: r.exercise })}><${Icon} name="pencil-simple" /></button>`}</li>`)}</ul>`
  /** The others are drawn before their turn comes, while the list is scrolled. */
  const more = ({ currentTarget: { scrollTop, clientHeight, scrollHeight } }) => { if (most < own.length + list.length && scrollTop + 3 * clientHeight > scrollHeight) setMost(most + 2 * FEW) }
  const [mine, others] = [own.slice(0, most), list.slice(0, Math.max(0, most - own.length))]
  return html`<${Dialog} key="search" title=${title} onClose=${onClose}>
    <${Field} label="Nome o muscolo"><input type="search" value=${query} onInput=${(e) => setQuery(e.target.value)} autofocus /><//>
    ${own.length + list.length > 0 ? html`<div class="picks" onScroll=${more}>
      ${mine.length > 0 && html`<h3>Dalle tue schede</h3>${rows(mine)}`}
      ${others.length > 0 && html`${own.length > 0 && html`<h3>Elenco standard</h3>`}${rows(others)}`}</div>` : html`<p>${none}</p>`}
    <${ErrorNote}>${error}<//>
    ${create && html`<button class="btn" onClick=${() => setForm({ name: isNew ? name : '' })}><${Icon} name="plus" />${isNew ? `Crea “${name}”` : 'Nuovo esercizio'}</button>`}
  <//>`
}

/** Adds an exercise, or corrects one: its name, what it trains and the names trainers give it. onDone(exercise or null when deleted) */
function ExerciseForm({ exercise, name: typed = '', state, refresh, onClose, onDone }) {
  const [name, setName] = useState(exercise?.name ?? typed)
  const [kind, setKind] = useState({ equipment: exercise?.equipment ?? 'macchina', muscle: exercise?.muscle ?? '' })
  const [names, setNames] = useState(exercise?.own ?? [])
  const [next, setNext] = useState('')
  const [moving, setMoving] = useState(null) // a name of the sheets to join to another exercise
  const { busy, error, run } = useAction()
  // What is typed and not added yet counts too.
  const all = next.trim() && !names.some((n) => plain(n) === plain(next)) ? [...names, next.trim()] : names
  const add = () => { setNames(all); setNext('') }
  const known = [...new Set(exercise?.aliases ?? [])].filter((n) => !names.includes(n))
  const elsewhere = next.trim() && exactExercise(state.exercises, next)
  const save = (work) => run(async () => { const done = await work(); await refresh(); onDone(done) })
  if (moving) {
    return html`<${ExerciseSearch} title=${`Sposta “${moving}” in`} start=${moving} state=${state} refresh=${refresh} onClose=${() => setMoving(null)}
      onPick=${({ exercise: to }) => (to.id === exercise.id ? setMoving(null) : save(async () => { await api('POST', `exercises/${exercise.id}/move`, { label: moving, to: to.id }); return exercise }))} />`
  }
  return html`<${Dialog} title=${exercise ? 'Modifica esercizio' : 'Nuovo esercizio'} onClose=${onClose}>
    <form class="stack" onSubmit=${(e) => { e.preventDefault(); save(() => api(exercise ? 'PUT' : 'POST', exercise ? `exercises/${exercise.id}` : 'exercises', { name, ...kind, names: all })) }}>
      <${Field} label="Nome standard"><input value=${name} maxlength="80" onInput=${(e) => setName(e.target.value)} autofocus=${!exercise} /><//>
      <${KindFields} state=${state} value=${kind} onChange=${setKind} />
      <div class="add"><${Field} label="Nomi associati" hint=${elsewhere && elsewhere.id !== exercise?.id ? `Ora associato a ${elsewhere.name}.` : null}>
          <input value=${next} maxlength="80" placeholder="Es. Lat pulldown" enterkeyhint="done" onInput=${(e) => setNext(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} /><//>
        <button type="button" class="btn" disabled=${all === names} onClick=${add}>Aggiungi</button></div>
      ${names.length > 0 && html`<div class="names">${names.map((n) => html`<button type="button" key=${n} class="chip" aria-label=${`Togli ${n}`} onClick=${() => setNames(names.filter((x) => x !== n))}>${n}<${Icon} name="x" /></button>`)}</div>`}
      ${exercise?.sheets.length > 0 && html`<div class="field"><span>Nomi sulle tue schede, tocca per spostarli in un altro esercizio</span>
        <div class="names">${exercise.sheets.map((n) => html`<button type="button" key=${n} class="chip" disabled=${busy} onClick=${() => setMoving(n)}>${n}<${Icon} name="caret-right" /></button>`)}</div></div>`}
      <p class="hint">${known.length ? `Già riconosciuti: ${known.join(', ')}.` : 'Nomi usati dai trainer, riconosciuti nella lettura delle schede.'}</p>
      <${ErrorNote}>${error}<//>
      <div class=${exercise?.custom && !exercise.used ? 'pair' : 'stack'}>
        ${exercise?.custom && !exercise.used && html`<button type="button" class="btn danger" disabled=${busy} onClick=${() => save(async () => { await api('DELETE', `exercises/${exercise.id}`); return null })}>Elimina</button>`}
        <button class="btn act" disabled=${busy || !name.trim() || !kind.muscle}>Salva</button></div>
    </form>
  <//>`
}

/** The whole list, to look after it outside of a sheet. */
export function Exercises({ state, refresh }) {
  const [query, setQuery] = useState('')
  const [form, setForm] = useState(null)
  const { list } = useMemo(() => findExercises(state.exercises.map((e) => ({ ...e, aliases: [...e.labels, ...e.aliases] })), query), [query, state.exercises])
  return html`<main class="page">
    <${Top} title="Esercizi" back="#/schede"><button class="btn act small" onClick=${() => setForm({ name: query.trim() })}><${Icon} name="plus" />Nuovo</button><//>
    <${Field} label="Nome o muscolo"><input type="search" value=${query} onInput=${(e) => setQuery(e.target.value)} /><//>
    ${!list.length && html`<p class="empty">Nessun risultato.</p>`}
    <ul class="rows exercises">${list.map(({ exercise: e }) => html`<li key=${e.id}><button onClick=${() => setForm({ exercise: state.exercises.find((x) => x.id === e.id) })}>
      <span>${e.name}<small>${[e.muscle, ...e.own, ...e.labels.filter((l) => !e.own.includes(l))].join(', ')}</small></span><${Icon} name="pencil-simple" /></button></li>`)}</ul>
    ${form && html`<${ExerciseForm} ...${form} state=${state} refresh=${refresh} onClose=${() => setForm(null)} onDone=${() => setForm(null)} />`}
  </main>`
}
