import {
  html, useMemo, useRef, useState, api, Icon, ErrorNote, Loading, Reps, Kilos,
  useLoad, useScrollBack, andThen, day, leave, lookUp, plain, plural, planName, sameName,
} from './ui.js'

// Looking an exercise up in all the sheets: when it was done, for how many repetitions and with which weights.

/** before: the search to go on with, after a sheet it led to. */
export function Found({ state, query, before }) {
  const { data, error, reload } = useLoad(() => api('GET', 'plans'), [])
  const [only, setOnly] = useState(before?.only && { query: before.query, id: before.only })
  const box = useRef(null)

  const { sheets, exercises } = useMemo(() => {
    const found = lookUp(data ?? [], state.exercises, query)
    // The exercises it can be, the ones called like the search first, then the most frequent.
    const count = new Map()
    for (const s of found) for (const id of new Set(s.items.map((i) => i.exerciseId))) count.set(id, (count.get(id) ?? 0) + 1)
    const later = (e) => (plain(e.name).startsWith(plain(query)) ? 0 : 1)
    return { sheets: found, exercises: state.exercises.filter((e) => count.has(e.id)).sort((a, b) => later(a) - later(b) || count.get(b.id) - count.get(a.id)) }
  }, [data, query, state.exercises])
  const chosen = only?.query === query && exercises.some((e) => e.id === only.id) ? only.id : null
  const shown = sheets.map((s) => ({ ...s, items: s.items.filter((i) => !chosen || i.exerciseId === chosen) })).filter((s) => s.items.length)

  useScrollBack(box, before, Boolean(data))
  const follow = (e) => e.target.closest('a') && leave('schede', { query, only: chosen, top: box.current.closest('main').scrollTop })

  return html`<div ref=${box} class="found" onClick=${follow}>
    <${ErrorNote} retry=${reload}>${error}<//>
    ${!data && !error && html`<${Loading} />`}
    ${data && html`
      <p class="summary" role="status">${shown.length ? plural(shown.length, 'scheda', 'schede') : 'Nessuna scheda con questo esercizio.'}</p>
      ${exercises.length > 1 && html`<div class="days" role="group" aria-label="Esercizi trovati">
        <button type="button" aria-pressed=${!chosen} onClick=${() => setOnly(null)}>Tutti</button>
        ${exercises.map((e) => html`<button type="button" key=${e.id} aria-pressed=${chosen === e.id} onClick=${() => setOnly({ query, id: e.id })}>${e.name}</button>`)}</div>`}
      ${shown.map((s) => html`<${Sheet} key=${s.id} plan=${state.plans.find((p) => p.id === s.id)} items=${s.items} />`)}`}
  </div>`
}

/** A sheet with the exercises found on it. Its name opens it, an exercise opens it there. */
function Sheet({ plan, items }) {
  if (!plan) return null
  const { id, name, active, startedOn, endedOn } = plan
  const until = active ? 'in uso' : endedOn && `${name === planName(startedOn) ? '' : `dal ${day(startedOn)} `}al ${day(endedOn)}`
  return html`<section class="block">
    <h2><a href=${`#/schede/${id}`}><span>${name} <small>${until}</small></span><${Icon} name="caret-right" /></a></h2>
    <ul>${items.map((i, n) => html`<li key=${n}><a href=${`#/schede/${id}/esercizio/${i.exerciseId}`}>
      <span class="name">${i.label}<small>${[!sameName(i.name, i.label) && i.name, i.day].filter(Boolean).join(', ')}</small></span>
      <span class="reps"><${Reps} item=${i} /></span><span class="kilos"><${Used} item=${i} /></span></a></li>`)}</ul>
  </section>`
}

/** Weights used on that sheet; on the one in use, before the first workout, the ones to start with. */
function Used({ item }) {
  const { last, tip, perSide, equipment } = item
  if (tip?.some((kg) => kg > 0)) return html`<span class="tip"><${Kilos} weights=${tip} perSide=${perSide} /></span><small>suggerito</small>`
  if (!last?.sets.some((s) => s.weight)) return html`<small>${equipment === 'corpo' ? 'corpo libero' : 'nessun peso'}</small>`
  return html`<${Kilos} weights=${last.sets.map((s) => s.weight)} perSide=${perSide} />${andThen(item) && html`<small>${andThen(item)}</small>`}`
}
