import {
  html, useEffect, useState, api, Icon, ErrorNote, Loading, Dialog, Top, Field, Named, Picture, Reps, Kilos, Todo,
  useLoad, useAction, useWakeLock, comeBack, day, doubts, hour, span, today, plain, plural, andThen,
} from './ui.js'
import { Editor, Photos, Viewer, photoUrl } from './editor.js'
import { Exercises } from './exercises.js'
import { Found } from './found.js'
import { PauseDialog, pausedIn, PauseRow } from './pauses.js'
import { reading } from './api.js'
import { shrink, takenAt } from './photo.js'

export function Plans({ state, refresh, path: [id, action, exercise, from] }) {
  if (id === 'nuova') return html`<${NewPlan} state=${state} refresh=${refresh} />`
  if (id === 'esercizi') return html`<${Exercises} state=${state} refresh=${refresh} />`
  if (id === 'bozza') return html`<${Draft} key=${action} id=${action} state=${state} refresh=${refresh} />`
  if (id) return html`<${Plan} key=${id} id=${id} edit=${action === 'modifica'} found=${action === 'esercizio' ? Number(exercise) : null} back=${from === 'progressi' ? '#/progressi' : '#/schede'} state=${state} refresh=${refresh} />`
  return html`<${Sheets} state=${state} refresh=${refresh} />`
}

/** The first photo of a sheet, or a drawing of one. */
function Thumb({ src }) {
  const drawn = html`<span class="thumb"><${Icon} name="clipboard-text" /></span>`
  return src ? html`<${Picture} src=${src} alt="" loading="lazy">${drawn}<//>` : drawn
}

/** All the sheets, or only the ones with the exercise looked for. */
function Sheets({ state, refresh }) {
  const [before] = useState(() => comeBack('schede'))
  const [query, setQuery] = useState(before?.query ?? '')
  const [pause, setPause] = useState(null) // the one to change, or 'new'
  const row = (p) => html`<li key=${p.id}><a href=${`#/schede/${p.id}`}>
    <${Thumb} src=${p.photo && photoUrl(p.photo)} />
    <span>${p.name}<small>${period(p, state.pauses)}${p.todo > 0 && html`, <span class="unsure">${plural(p.todo, 'giorno', 'giorni')} da definire</span>`}</small></span><${Icon} name="caret-right" /></a></li>`
  // The latest first, every pause in its place.
  const past = [...state.plans.filter((p) => !p.active), ...state.pauses].sort((a, b) => (a.startedOn < b.startedOn ? 1 : -1))
  const lists = html`<${Drafts} state=${state} refresh=${refresh} />
    ${!state.plans.length && !state.drafts.length && html`<p class="empty">Nessuna scheda. Dopo il caricamento: scheda in uso e storico con gli ultimi pesi.</p>`}
    ${state.plan && html`<section class="block"><h2>In uso</h2><ul class="rows">${state.plans.filter((p) => p.active).map(row)}</ul></section>`}
    ${state.plans.length > 0 && html`<section class="block"><div class="day-head"><h2>Storico</h2><button class="link" onClick=${() => setPause('new')}><${Icon} name="plus" />Aggiungi pausa</button></div>
      <ul class="rows">${past.map((one) => ('name' in one ? row(one) : html`<${PauseRow} key=${`pausa-${one.id}`} pause=${one} onOpen=${setPause} />`))}</ul></section>`}
    <section class="block"><h2>Esercizi</h2><ul class="rows"><li><a href="#/schede/esercizi"><span class="thumb"><${Icon} name="barbell" /></span>
      <span>Elenco esercizi<small>Nomi standard e nomi associati</small></span><${Icon} name="caret-right" /></a></li></ul></section>`
  return html`<main class="page">
    <${Top} title="Schede"><a class="btn act small" href="#/schede/nuova"><${Icon} name="plus" />Nuova</a><//>
    ${state.plans.length > 0 && html`<${Field} label="Cerca esercizio o muscolo"><input type="search" value=${query} autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"
      onInput=${(e) => setQuery(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} /><//>`}
    ${plain(query).length > 1 ? html`<${Found} state=${state} query=${query} before=${before} />` : lists}
    ${pause && html`<${PauseDialog} pause=${pause === 'new' ? null : pause} state=${state} refresh=${refresh} onClose=${() => setPause(null)} />`}
  </main>`
}

/** "Da 7 settimane, 21 allenamenti" or "Dal 09/04/2026 al 13/07/2026, 3 settimane di pausa, 28 allenamenti" */
function period(p, pauses) {
  const end = p.endedOn ?? today()
  const paused = pausedIn(pauses, p.startedOn, end)
  return [p.active ? `Da ${span(p.startedOn)}` : `Dal ${day(p.startedOn)} al ${day(end)}`, paused && `${paused} di pausa`, p.workouts > 0 && plural(p.workouts, 'allenamento', 'allenamenti')].filter(Boolean).join(', ')
}

// --- One plan ------------------------------------------------------------------------
/** found: the exercise it was opened for, shown at once. back: the screen it was opened from. */
function Plan({ id, edit, found, back, state, refresh }) {
  const { data: plan, error, reload } = useLoad(() => api('GET', `plans/${id}`), [id, edit])
  const [confirm, setConfirm] = useState(false)
  const [viewed, setViewed] = useState(null)
  const action = useAction()
  useEffect(() => { if (plan && found) document.querySelector('.plan-list .on')?.scrollIntoView({ block: 'center' }) }, [Boolean(plan), found])
  if (!plan) return html`<main class="page"><${Top} title="Scheda" back=${back} /><${ErrorNote} retry=${reload}>${error}<//>${!error && html`<${Loading} />`}</main>`
  if (edit) {
    return html`<${Editor} state=${state} refresh=${refresh} plan=${{ ...plan, rawText: plan.raw_text, unread: [] }} photos=${plan.photos.map((id) => ({ id }))} title="Modifica scheda" back=${`#/schede/${id}`}
      onSave=${async (b) => { await api('PUT', `plans/${id}`, b); await refresh(); location.hash = `#/schede/${id}` }} />`
  }
  return html`<main class="page">
    <${Top} title=${plan.name} back=${back}><button class="square" aria-label="Elimina scheda" onClick=${() => setConfirm(true)}><${Icon} name="trash" /></button><//>
    <div class="actions">
      ${!plan.active && html`<button class="btn act small" disabled=${action.busy} onClick=${() => action.run(async () => { await api('POST', `plans/${id}/activate`, {}); await refresh(); reload() })}>Usa questa scheda</button>`}
      ${Boolean(plan.active) && html`<button class="btn small" disabled=${action.busy} onClick=${() => action.run(async () => { await api('POST', `plans/${id}/archive`, {}); await refresh(); reload() })}><${Icon} name="archive" />Sposta nello storico</button>`}
      <a class="btn small" href=${`#/schede/${id}/modifica`}><${Icon} name="pencil-simple" />Modifica</a>
    </div>
    <${ErrorNote}>${action.error}<//>
    <p class="summary">${period({ ...plan, workouts: state.plans.find((p) => p.id === plan.id)?.workouts }, state.pauses)}</p>
    <${Photos} photos=${plan.photos.map((id) => ({ id }))} onOpen=${setViewed} />
    ${plan.days.map((d) => html`<section class="block" key=${d.id}><div class="day-head"><h2>${d.name}</h2>
      ${(Boolean(plan.active) || d.todo) && html`<${Todo} on=${d.todo} disabled=${action.busy} onClick=${() => action.run(async () => { await api('PUT', `days/${d.id}`, { todo: !d.todo }); await refresh(); reload() })} />`}</div>
      <table class="board plan-list"><thead><tr><th scope="col">Esercizio</th><th scope="col">Ripetizioni</th><th scope="col">${plan.active ? 'Peso attuale' : 'Ultimo peso'}</th></tr></thead>
        <tbody>${d.items.map((i, n) => html`<tr key=${n} class=${i.exerciseId === found ? 'on' : ''}><th scope="row"><${Named} item=${i} class=${`name ${doubts(i.doubt).name ? 'unsure' : ''}`}>${details(i)}<//></th><td class=${`reps ${doubts(i.doubt).sets ? 'unsure' : ''}`}><${Reps} item=${i} /></td>
          <td class="wide long">${lastWeight(i)}</td></tr>`)}</tbody></table>
    </section>`)}
    ${viewed && html`<${Viewer} ...${viewed} onClose=${() => setViewed(null)} />`}
    ${confirm && html`<${Dialog} title="Eliminare la scheda?" onClose=${() => setConfirm(false)}>
      <p>Scheda e foto verranno eliminate definitivamente. Gli allenamenti registrati restano nello storico.</p>
      <${ErrorNote}>${action.error}<//>
      <div class="pair"><button class="btn" onClick=${() => setConfirm(false)}>Annulla</button>
        <button class="btn danger" disabled=${action.busy} onClick=${() => action.run(async () => { await api('DELETE', `plans/${id}`); await refresh(); location.hash = '#/schede' })}>Elimina</button></div>
    <//>`}
  </main>`
}

const details = (i) => [andThen(i), i.linked && 'alternato con il successivo', i.rest && `recupero ${i.rest} s`, i.notes].filter(Boolean).join(', ')

/** Last weight used while following the plan: one number, or one per set when they differ. */
function lastWeight({ last, perSide, tip, equipment }) {
  // Not used yet: the ones to start with.
  if (tip?.some((kg) => kg > 0)) return html`<span class="tip"><${Kilos} weights=${tip} perSide=${perSide} /></span><small class="when">suggerito</small>`
  if (!last || !last.sets.some((s) => s.weight)) return html`<small>${last || equipment === 'corpo' ? 'corpo libero' : 'nessuno'}</small>`
  return html`<${Kilos} weights=${last.sets.map((s) => s.weight)} perSide=${perSide} /><small class="when">${day(last.date)}</small>`
}

// --- Drafts: sheets uploaded and not saved yet ---------------------------------------------

const draftName = (d) => d.name ?? `Foto del ${day(d.createdAt)}, ${hour(d.createdAt)}`
const draftStatus = (d) => (d.ready ? [plural(d.items, 'esercizio', 'esercizi'), d.checks > 0 && `${d.checks} da verificare`, d.dateDoubt && 'data da verificare'].filter(Boolean).join(', ') : 'Da leggere')

/** Keeps the state up to date while photos are read on the server. */
function useReading({ left }, refresh) {
  const reading = left > 0
  // Photos are read, and drafts corrected, after the last time the state was loaded.
  useEffect(() => { refresh().catch(() => {}) }, [])
  useEffect(() => {
    if (!reading) return
    const timer = setInterval(() => refresh().catch(() => {}), 2500)
    return () => clearInterval(timer)
  }, [reading])
}

/** How far the reading is. photos: [{ id, cropped }], `cropped` once it is over. */
function Reading({ photos }) {
  const done = photos.filter((p) => p.cropped).length
  const left = (photos.length - done) * reading.seconds()
  return html`<div class="reading" role="status">
    <p>Lettura delle foto: ${done} di ${photos.length}. Circa ${left < 90 ? `${left} secondi` : `${Math.round(left / 60)} minuti`}.</p>
    <progress max=${photos.length} value=${done} aria-label="Foto lette"></progress>
    <div class="photos">${photos.map((p) => html`<img key=${p.id} class=${p.cropped ? '' : 'waiting'} src=${photoUrl(p.id, p.cropped)} alt="" />`)}</div>
    <p class="hint">${reading.hint}</p></div>`
}

/** Every sheet still to be completed, to go on with or to delete: nothing stays hidden on the server. */
export function Drafts({ state, refresh }) {
  const [removing, setRemoving] = useState(null)
  const action = useAction()
  useReading(state, refresh)
  if (!state.drafts.length) return null
  const waiting = state.left > 0 ? state.drafts.filter((d) => !d.ready) : []
  const rows = state.drafts.filter((d) => !waiting.includes(d))
  return html`<section class="block"><h2>Da completare</h2>
    ${waiting.length > 0 && html`<${Reading} photos=${waiting.flatMap((d) => d.photos)} />`}
    <ul class="rows">${rows.map((d) => html`<li key=${d.id} class="split"><a href=${`#/schede/bozza/${d.id}`}>
        <${Thumb} src=${d.photos.length > 0 && photoUrl(d.photos[0].id, d.photos[0].cropped)} />
        <span>${draftName(d)}<small>${draftStatus(d)}</small></span></a>
      <button class="square" aria-label=${`Elimina ${draftName(d)}`} onClick=${() => setRemoving(d)}><${Icon} name="trash" /></button></li>`)}</ul>
    ${removing && html`<${Dialog} title="Eliminare la bozza?" onClose=${() => setRemoving(null)}>
      <p>${removing.photos.length ? 'Foto e correzioni verranno eliminate definitivamente.' : 'Le correzioni verranno eliminate definitivamente.'}</p>
      <${ErrorNote}>${action.error}<//>
      <div class="pair"><button class="btn" onClick=${() => setRemoving(null)}>Annulla</button>
        <button class="btn danger" disabled=${action.busy} onClick=${() => action.run(async () => { await api('DELETE', `drafts/${removing.id}`); setRemoving(null); await refresh() })}>Elimina</button></div>
    <//>`}
  </section>`
}

// --- New plan: photo or text, reading, check --------------------------------------------
let handoff = null // files or text chosen on another screen, taken over by NewPlan

export function PlanSource({ onStart, typed = '' }) {
  const [writing, setWriting] = useState(Boolean(typed))
  const [text, setText] = useState(typed)
  const start = onStart ?? ((source) => { handoff = source; location.hash = '#/schede/nuova' })
  const take = (list) => { const files = [...list].filter((f) => f.type.startsWith('image/')); if (files.length) start({ files }) }
  const [over, setOver] = useState(false)
  // From a computer the photos can also be dropped or pasted anywhere on the page.
  useEffect(() => {
    const has = (e) => e.dataTransfer?.types.includes('Files')
    const hover = (e) => { if (has(e)) { e.preventDefault(); setOver(true) } }
    const leave = (e) => { if (!e.relatedTarget) setOver(false) }
    const drop = (e) => { if (has(e)) { e.preventDefault(); setOver(false); take(e.dataTransfer.files) } }
    const paste = (e) => take(e.clipboardData?.files ?? [])
    const all = { dragover: hover, dragleave: leave, drop, paste }
    for (const [name, on] of Object.entries(all)) addEventListener(name, on)
    return () => { for (const [name, on] of Object.entries(all)) removeEventListener(name, on) }
  }, [])
  const photos = (props) => html`<input type="file" accept="image/*" ...${props} onChange=${(e) => take(e.target.files)} />`
  if (writing) {
    return html`<section class="source">
      <${Field} label="Testo della scheda" hint="Un esercizio per riga. Esempio: A) Panca piana 4x8 60"><textarea rows="12" value=${text} onInput=${(e) => setText(e.target.value)} autofocus></textarea><//>
      <button class="btn act" disabled=${!text.trim()} onClick=${() => start({ text })}>Leggi testo</button>
      <button class="link" onClick=${() => setWriting(false)}>Usa le foto</button>
    </section>`
  }
  return html`<section class="source">
    <label class=${`drop ${over ? 'over' : ''}`}><${Icon} name="images" />
      <b>Foto della scheda</b><span>Fronte e retro, anche di più schede insieme.</span>
      <span class="btn act">Scegli foto</span><small>Oppure trascinale o incollale qui.</small>${photos({ multiple: true })}</label>
    <div class="ways"><label class="btn snap"><${Icon} name="camera" />Scatta${photos({ capture: 'environment' })}</label>
      <button class="btn" onClick=${() => setWriting(true)}><${Icon} name="text-aa" />Scrivi testo</button></div>
    <p class="hint">Foglio disteso, luce uniforme, inquadratura dritta.</p>
  </section>`
}

/** Uploads the photos, or reads the text, into drafts that take it from there. */
function NewPlan({ state, refresh }) {
  const [job, setJob] = useState({ files: [], sent: [], text: '' })
  const upload = useAction()
  const { files, sent, text } = job
  const uploaded = files.length > 0 && sent.length === files.length
  const drafts = state.drafts.filter((d) => d.photos.some((p) => sent.includes(p.id)))
  useReading({ left: uploaded ? 1 : 0 }, refresh)
  useWakeLock(files.length > 0)

  // After an error it goes on from the first photo not sent yet.
  const go = (from) => upload.run(async () => {
    let next = from
    setJob(next)
    if (from.text) return location.replace(`#/schede/bozza/${(await api('POST', 'drafts', { text: from.text })).id}`)
    for (const file of from.files.slice(from.sent.length)) {
      const { id } = await api('POST', `photos?taken=${await takenAt(file)}`, await shrink(file))
      next = { ...next, sent: [...next.sent, id] }
      setJob(next)
    }
    await refresh()
  })
  const begin = (source) => go({ files: [], sent: [], text: '', ...source })
  useEffect(() => {
    const source = handoff
    handoff = null
    if (source) begin(source)
  }, [])
  // One sheet: straight to it. More: to the list.
  const ready = uploaded && drafts.length > 0 && drafts.every((d) => d.ready)
  useEffect(() => { if (ready) location.replace(drafts.length === 1 ? `#/schede/bozza/${drafts[0].id}` : '#/schede') }, [ready])

  const count = `Foto ${Math.min(sent.length + 1, files.length)} di ${files.length}`
  return html`<main class="page"><${Top} title="Nuova scheda" back="#/schede" />
    ${upload.busy && html`<div role="status"><p class="summary">${files.length ? `${count}: caricamento in corso.` : 'Lettura del testo.'}</p><${Loading} rows=${4} /></div>`}
    ${!upload.busy && uploaded && html`<${Reading} photos=${drafts.flatMap((d) => d.photos)} />`}
    ${!upload.busy && !uploaded && html`<${ErrorNote} retry=${() => go(job)}>${upload.error && (files.length ? `${count} non caricata. ${upload.error}` : upload.error)}<//><${PlanSource} onStart=${begin} typed=${text} />`}</main>`
}

/** A draft: once its photos are read, the plan is checked and saved. */
function Draft({ id, state, refresh }) {
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState(null)
  const [turn, setTurn] = useState(0) // a new one shows the draft as it is now on the server
  const reload = () => { setDraft(null); setError(null); setTurn((n) => n + 1) }
  const waiting = !draft?.data || draft.photos.some((p) => !p.read)

  useEffect(() => {
    let here = true
    async function open() {
      for (;;) {
        const now = await api('POST', `drafts/${id}/open`, {})
        if (!here) return
        setDraft(now)
        if (now.data && now.photos.every((p) => p.read)) return
        await new Promise((done) => setTimeout(done, 1500))
        if (!here) return
      }
    }
    open().catch((err) => here && setError(err.message))
    refresh().catch(() => {})
    return () => { here = false }
  }, [id, turn])

  if (error || waiting) {
    return html`<main class="page"><${Top} title="Verifica scheda" back="#/schede" /><${ErrorNote} retry=${reload}>${error}<//>
      ${!error && (draft ? html`<${Reading} photos=${draft.photos.map((p) => ({ id: p.id, cropped: p.read }))} />` : html`<${Loading} />`)}</main>`
  }
  const lost = draft.photos.filter((p) => p.failed).length
  const empty = draft.data.days.every((d) => !d.items.length)
  return html`<${Editor} key=${turn} state=${state} refresh=${refresh} plan=${draft.data} draftId=${id} photos=${draft.photos} title="Verifica scheda" back="#/schede"
    problem=${lost > 0 ? `${plural(lost, 'foto non letta', 'foto non lette')}. Apri la foto per rileggerla.` : empty && 'Nessun esercizio riconosciuto. Aggiungili manualmente o carica una foto più nitida.'}
    onReload=${reload}
    onSave=${async (b) => {
      await api('POST', 'plans', { ...b, draftId: Number(id) })
      await refresh()
      location.replace(b.old || new Date(b.startedOn) < Date.now() - 75 * 86_400_000 ? '#/schede' : '#/')
    }} />`
}
