import {
  html, useEffect, useLayoutEffect, useRef, useState, api, Icon, ErrorNote, Dialog, NumberInput, DateInput, Top, Field, KindFields, Reps, Todo,
  useAction, doubts, planName, plural, target, twoNumbers, num, Choice, UNDATED, drops, lighter, moveItem,
} from './ui.js'
import { ExerciseSearch, exactExercise } from './exercises.js'
import { readNotation } from './notation.js'
import { shrink, takenAt } from './photo.js'
import { dragRow } from './drag.js'

// Checking a sheet: what was read, the row of the photo it comes from and the weights to copy from it.

let keys = 0
const signature = (i) => `${i.name} ${i.weights}`
/** saved: a sheet already saved, where "per lato" is checked again only if the exercise or its weights change. */
const withKeys = (days, saved) => days.map((d) => ({ ...d, key: ++keys, items: d.items.map(({ doubt, ...i }) => ({ ...i, ...doubt, drops: i.drops ?? i.finish?.weights ?? [], ...(saved && { saved: signature(i) }), key: ++keys })) }))
const emptyItem = (item) => ({ key: ++keys, label: '', name: '', sets: 3, repsMin: 10, repsMax: 10, scheme: null, timed: false, finish: null, hold: null, rest: null, weights: [], drops: [], perSide: false, linked: false, notes: '', ...item })

/** First letter not taken yet: "Giorno B" */
function newDayName(days) {
  const letter = [...'ABCDEFGH'].find((l) => !days.some((d) => d.name.startsWith(`Giorno ${l}`)))
  return letter ? `Giorno ${letter}` : `Giorno ${days.length + 1}`
}

/** One weight for each set, or one for all: a field left empty takes the one before it. */
function wholeWeights(list) {
  const known = list.slice(0, list.findLastIndex((kg) => kg !== null) + 1)
  return known.map((kg, n) => kg ?? known.slice(0, n).findLast((x) => x !== null) ?? known.find((x) => x !== null))
}

/** Most weights an exercise can have: one for each set, or the main one and five lighter ones. */
const mostWeights = (item) => (drops(item) ? 6 : item.scheme?.length ?? item.sets ?? 12)

const isTyped = (i) => [...i.weights, ...(drops(i) ? i.drops ?? [] : [])].some((kg) => kg !== null)

/**
 * What is used where a field is left empty: the suggested weight on the sheet in use, else the one before it; the lighter
 * weights of a set follow the first. One for each field.
 */
function fillers(item, tip, count, equipment = item.equipment) {
  const suggested = tip?.weights.some((kg) => kg > 0) ? tip.weights : []
  if (drops(item)) return [suggested[0] ?? null, ...lighter({ ...item, equipment, finish: { ...item.finish, weights: null } }, item.weights[0] ?? suggested[0])]
  const fill = []
  for (let n = 0; n < count; n++) fill.push(suggested[n] ?? (n ? item.weights[n - 1] ?? fill[n - 1] : null))
  return fill
}

/**
 * An exercise as it is saved. `drops`, the lighter weights, are apart while it is edited: the notation can change above them.
 * Suggested weights are not written on the sheet, they are not lifted yet: only beside others typed by hand.
 */
function finished({ drops: noted = [], saved: _, ...i }, tip) {
  const less = drops(i)
  const count = less ? 1 : Math.min(mostWeights(i), Math.max(i.scheme?.length ?? 1, i.weights.length))
  const fill = tip && isTyped({ ...i, drops: noted }) ? fillers(i, tip, count) : []
  return {
    ...i, name: i.name.trim() || i.label,
    weights: wholeWeights(fill.length ? Array.from({ length: count }, (_, n) => i.weights[n] ?? fill[n] ?? null) : i.weights.slice(0, count)),
    finish: less ? { ...i.finish, weights: wholeWeights(noted) } : i.finish,
  }
}

/** "Per lato" as chosen by hand or written on the sheet; null when it can be guessed. */
const sideOf = (i) => (i.sideChosen || (i.perSide && !i.sideGuessed) || i.saved === signature(i) ? i.perSide : null)

/**
 * What the server knows about the weights of the exercises, asked again when something they depend on changes:
 * { [key]: { name, perSide, weights, reason } }.
 */
function useTips(days, about) {
  const [tips, setTips] = useState({})
  const ask = JSON.stringify({ ...about, items: days.flatMap((d) => d.items.map((i, n) => ({
    key: i.key, name: i.name.trim() || i.label, label: i.label, sets: i.sets, repsMin: i.repsMin, repsMax: i.repsMax, scheme: i.scheme, timed: i.timed,
    finish: i.finish && { ...i.finish, weights: null }, hold: i.hold, notes: i.notes, turn: i.linked || Boolean(d.items[n - 1]?.linked), weights: wholeWeights(i.weights), perSide: sideOf(i),
  }))) })
  useEffect(() => {
    let here = true
    const { items, ...rest } = JSON.parse(ask)
    const timer = setTimeout(() => api('POST', 'tips', { ...rest, items: items.map(({ key: _, ...i }) => i) })
      .then((r) => here && setTips(Object.fromEntries(r.items.flatMap((tip, n) => (tip ? [[items[n].key, { ...tip, name: items[n].name }]] : [])))), () => {}), 350)
    return () => { here = false; clearTimeout(timer) }
  }, [ask])
  return tips
}

/** Keeps a draft up to date on the server while it is being checked. */
function useAutosave(draftId, data) {
  const [status, setStatus] = useState('')
  const text = draftId ? JSON.stringify(data) : ''
  const box = useRef({ saved: text, sending: null, held: false }).current
  box.text = text
  async function send(leaving) {
    if (box.held || box.text === box.saved || (box.sending && !leaving)) return
    const { text: sent, saved: before } = box
    box.saved = sent
    // keepalive: it goes through even if the page is closed. Browsers allow it up to 64 KB.
    box.sending = api('PUT', `drafts/${draftId}`, { data: JSON.parse(sent) }, { keepalive: sent.length < 60_000 })
    try {
      await box.sending
      if (!box.held) setStatus('Bozza salvata')
    } catch {
      box.saved = before
      if (!box.held) setStatus('Bozza non salvata')
      return
    } finally {
      box.sending = null
    }
    // What changed in the meantime. One at a time, so an older version never lands on a newer one.
    if (!leaving) send()
  }
  useEffect(() => {
    const timer = setTimeout(send, 900)
    return () => clearTimeout(timer)
  }, [text])
  // Going back, closing the page or locking the phone does not wait for the timer.
  useEffect(() => {
    const leave = () => document.visibilityState === 'hidden' && send(true)
    document.addEventListener('visibilitychange', leave)
    return () => {
      document.removeEventListener('visibilitychange', leave)
      send(true)
    }
  }, [])
  /** While the draft becomes something else on the server there is nothing left to keep up to date. */
  async function hold(work) {
    await box.sending?.catch(() => {})
    box.held = true
    try { return await work() } catch (err) {
      box.held = false
      throw err
    }
  }
  /** The same, for work that starts from the draft as it is on the screen. */
  const settle = (work) => hold(async () => {
    if (box.text !== box.saved) await api('PUT', `drafts/${draftId}`, { data: JSON.parse(box.text) })
    box.saved = box.text
    return work()
  })
  return { status, hold, settle }
}

export function Editor({ state, refresh, plan, draftId, photos, title, back, problem, onSave, onReload }) {
  const [name, setName] = useState(plan.name)
  const [startedOn, setStartedOn] = useState(plan.startedOn)
  const [dateDoubt, setDateDoubt] = useState(plan.dateDoubt)
  // In use or history. A sheet older than another one is there for its weights, not to be followed: only what is
  // chosen by hand is kept in the draft, because the other sheets can change before it is completed.
  const [chosen, setChosen] = useState(plan.old ?? null)
  const others = plan.id ? [] : [state.plan, ...state.drafts.filter((d) => d.id !== Number(draftId))].filter(Boolean)
  // Alone, but from long ago: a sheet lasts about two months.
  const old = chosen ?? (others.some((x) => x.startedOn > startedOn) || Date.now() - new Date(startedOn) > 180 * 86_400_000)
  function changeDate(date) {
    // The proposed name follows the date, until it is changed by hand.
    if (name === planName(startedOn) || name === UNDATED) setName(planName(date))
    setStartedOn(date)
    setChosen(null)
    setDateDoubt(null)
  }
  const [days, setDays] = useState(() => withKeys(plan.days, Boolean(plan.id)))
  // Weights are suggested on the sheet to be followed. An old one says which were used.
  const inUse = plan.id ? Boolean(plan.active) : !old
  const tips = useTips(days, { startedOn, planId: plan.id ?? null, inUse })
  const tipOf = (i) => { const tip = inUse && tips[i.key]; return tip && tip.name === (i.name.trim() || i.label) && tip.perSide === i.perSide ? tip : null }
  useEffect(() => {
    // Forgetting "per lato" would halve the chart: it is set when the weights only make sense that way.
    const right = (i) => {
      const tip = tips[i.key]
      const perSide = Boolean(tip?.perSide && (inUse || isTyped(i)))
      return !tip || sideOf(i) !== null || perSide === i.perSide ? i : { ...i, perSide, sideGuessed: perSide }
    }
    setDays((list) => (list.some((d) => d.items.some((i) => right(i) !== i)) ? list.map((d) => ({ ...d, items: d.items.map(right) })) : list))
  }, [tips, inUse])
  const [unread, setUnread] = useState(plan.unread)
  const [raw, setRaw] = useState(plan.rawText)
  const [open, setOpen] = useState(null)
  const [viewed, setViewed] = useState(null) // { photo, box }
  const save = useAction()
  const reread = useAction()
  const items = days.flatMap((d) => d.items)
  // Days left for later are not to be checked now, and have no weights yet.
  const due = days.filter((d) => !d.todo).flatMap((d) => d.items)
  const checks = due.filter((i) => i.check).length
  const weighed = due.filter((i) => i.weights.some((kg) => kg !== null)).length
  const wide = useWide()
  const looked = useRef(null) // last exercise shown by the button in the dock
  const [gone, setGone] = useState(null) // { text, undo } of what was just deleted
  useEffect(() => {
    if (!gone) return
    const timer = setTimeout(() => setGone(null), 8000)
    return () => clearTimeout(timer)
  }, [gone])
  function removeDay(day, at) {
    setDays((list) => list.filter((x) => x.key !== day.key))
    setGone({ text: `“${day.name}” eliminato.`, undo: () => setDays((list) => list.toSpliced(at, 0, day)) })
  }
  function removeItem(day, item, n) {
    changeItems(day.key, (list) => list.filter((x) => x.key !== item.key))
    setGone({ text: `“${item.label || 'Esercizio'}” eliminato.`, undo: () => changeItems(day.key, (list) => list.toSpliced(n, 0, item)) })
  }
  const draft = useAutosave(draftId, { ...plan, name, startedOn, dateDoubt, old: chosen, days, unread, rawText: raw })

  const changeDay = (key, change) => setDays((list) => list.map((d) => (d.key === key ? { ...d, ...change } : d)))
  const changeItems = (key, change) => {
    save.setError(null)
    setDays((list) => list.map((d) => (d.key === key ? { ...d, items: change(d.items) } : d)))
  }
  const changeItem = (dayKey, itemKey, change) => changeItems(dayKey, (list) => list.map((x) => (x.key === itemKey ? { ...x, ...change } : x)))
  function addItem(dayKey, item, at = Infinity) {
    changeItems(dayKey, (list) => list.toSpliced(at, 0, item))
    setOpen(item.key)
  }
  /** A line that was not recognised goes after the exercise above it on the sheet. */
  function addLine(line) {
    setUnread((list) => list.filter((x) => x !== line))
    const words = line.text.replace(/\d.*$/, '').trim()
    const place = ({ strip }) => (strip && strip.photo === line.strip?.photo && strip.box[1] < line.strip.box[1] ? strip.box[1] : -1)
    const above = items.reduce((best, i) => (place(i) > (best ? place(best) : -1) ? i : best), null)
    const day = days.find((d) => d.items.includes(above)) ?? days.at(-1)
    addItem(day.key, emptyItem({ label: words.slice(0, 80), read: words, strip: line.strip }), above ? day.items.indexOf(above) + 1 : Infinity)
  }
  /** Moves an exercise to a place of a day, counted without it. */
  function place(key, dayKey, at) {
    save.setError(null)
    setDays((list) => moveItem(list, key, dayKey, at))
    requestAnimationFrame(() => document.getElementById(`item-${key}`)?.scrollIntoView({ block: 'nearest' }))
  }
  /** By one place with the arrow keys, into the day before or after when it is at the edge. */
  function step(key, at, n, by) {
    const to = n + by < 0 ? days[at - 1] : n + by >= days[at].items.length ? days[at + 1] : days[at]
    if (!to) return
    place(key, to.key, to === days[at] ? n + by : by < 0 ? to.items.length : 0)
    requestAnimationFrame(() => document.querySelector(`#item-${key} .grip`)?.focus())
  }

  /** From this exercise on it is another day: its letter was not read. */
  function split(dayKey, n) {
    setDays((list) => {
      const at = list.findIndex((d) => d.key === dayKey)
      const day = list[at]
      return [...list.slice(0, at), { ...day, items: day.items.slice(0, n) }, { key: ++keys, name: newDayName(list), todo: day.todo, items: day.items.slice(n) }, ...list.slice(at + 1)]
    })
  }

  const show = (key) => document.getElementById(`item-${key}`)?.scrollIntoView({ block: 'center' })
  /** The next doubt after the one shown before, then from the top again. */
  function nextCheck() {
    const from = due.findIndex((i) => i.key === looked.current) + 1
    const next = [...due.slice(from), ...due.slice(0, from)].find((i) => i.check)
    looked.current = next.key
    show(next.key)
  }
  const submit = () => save.run(() => {
    const unnamed = items.find((i) => !i.label.trim())
    const unknown = due.find((i) => i.unknown)
    if (unnamed) setOpen(unnamed.key)
    if (unnamed) throw new Error('Nome esercizio mancante.')
    if (unknown) {
      show(unknown.key)
      throw new Error(`“${unknown.label}” non riconosciuto. Seleziona l’esercizio o conferma il nome.`)
    }
    return draft.hold(() => onSave({ name, startedOn, old, days: days.filter((d) => d.items.length || d.id || d.todo).map((d) => ({ ...d, items: d.items.map((i) => finished(i, tipOf(i))) })), rawText: raw }))
  })

  const tools = (id) => draftId && html`<${PhotoTools} key=${id} id=${id} failed=${photos.find((p) => p.id === id)?.failed} alone=${photos.length === 1} drafts=${state.drafts.filter((d) => d.id !== Number(draftId) && d.ready)}
    onDo=${(work) => draft.settle(work)} onDone=${onReload} />`
  return html`<main class=${`editor ${wide && photos.length ? 'with-photo' : ''}`}>
    <${Top} title=${title} back=${back}>${due.length > 0 && !inUse && html`<small>Pesi ${weighed} di ${due.length}</small>`}<//>
    <div class="scroll">
      <${ErrorNote}>${problem}<//>
      <${Photos} photos=${photos} onOpen=${setViewed} onAdd=${draftId && ((files) => draft.settle(async () => {
        for (const file of files) await api('POST', `photos?draft=${draftId}&taken=${await takenAt(file)}`, await shrink(file))
        onReload()
      }))} />
      <div class="stack">
        <div class="pair"><${Field} label="Nome scheda"><input value=${name} maxlength="80" onInput=${(e) => setName(e.target.value)} /><//>
        <${Field} label="Data di inizio"><${DateInput} value=${startedOn} onChange=${changeDate} /><//></div>
        ${dateDoubt && html`<p class="hint"><${Icon} name="warning" />${dateDoubt} Verifica la data di inizio.</p>`}
        ${!plan.id && html`<${Choice} label="Stato" name="old" value=${old} options=${[[false, 'In uso'], [true, 'Storico']]} onChange=${setChosen} />
          <p class="hint">${old ? 'Riferimento per i pesi. Non sostituisce la scheda in uso.' : state.plan ? `“${state.plan.name}” verrà archiviata con gli ultimi pesi.` : 'Scheda da seguire in allenamento.'}</p>`}
        ${items.some((i) => !isTyped(i) && tipOf(i)?.weights.some((kg) => kg > 0)) && html`<p class="hint tip">In verde i pesi suggeriti.</p>`}
      </div>
      ${days.map((d, at) => html`<section class="block" key=${d.key} data-day=${d.key}>
        <div class="day-name"><input aria-label="Nome del giorno" value=${d.name} maxlength="60" onInput=${(e) => changeDay(d.key, { name: e.target.value })} />
          <${Todo} on=${d.todo} onClick=${() => { save.setError(null); changeDay(d.key, { todo: !d.todo }) }} />
          <button class="square" aria-label=${`Elimina ${d.name}`} onClick=${() => removeDay(d, at)}><${Icon} name="trash" /></button></div>
        <ul class="items">${d.items.map((i, n) => html`<${Item} key=${i.key} item=${i} tip=${tipOf(i)} state=${state} refresh=${refresh}
          open=${open === i.key} toggle=${() => setOpen(open === i.key ? null : i.key)} last=${n === d.items.length - 1}
          onView=${setViewed} follow=${wide}
          onSplit=${n > 0 && (() => split(d.key, n))}
          onChange=${(change) => changeItem(d.key, i.key, change)}
          onPlace=${(day, to) => place(i.key, day, to)} onStep=${(by) => step(i.key, at, n, by)}
          onRemove=${() => removeItem(d, i, n)} />`)}</ul>
        <div class="day-end"><button class="link" onClick=${() => addItem(d.key, emptyItem())}><${Icon} name="plus" />Aggiungi esercizio</button>
          <small>${plural(d.items.length, 'esercizio', 'esercizi')}</small></div>
      </section>`)}
      <p class="aside"><button class="link" onClick=${() => setDays((list) => [...list, { key: ++keys, name: newDayName(list), items: [] }])}><${Icon} name="plus" />Aggiungi giorno</button></p>

      ${unread.length > 0 && html`<section class="block"><h2>Righe non riconosciute</h2>
        <ul class="items">${unread.map((line) => html`<li key=${line}><div class="item"><span>${line.text}</span>
          <button class="link" disabled=${!days.length} onClick=${() => addLine(line)}>Aggiungi</button></div>
          ${line.strip?.view && html`<${Strip} ...${line.strip} onView=${setViewed} />`}</li>`)}</ul></section>`}

      ${plan.typed && html`<details class="block"><summary>Testo inserito</summary>
        <${Field} label="Testo modificabile"><textarea rows="10" value=${raw} onInput=${(e) => setRaw(e.target.value)}></textarea><//>
        <${ErrorNote}>${reread.error}<//>
        <button class="btn" disabled=${reread.busy || !raw.trim()} onClick=${() => reread.run(async () => {
          const read = await api('POST', 'parse', { text: raw })
          if (!read.days.length) throw new Error('Nessun esercizio riconosciuto nel testo.')
          setDays(withKeys(read.days))
          setUnread(read.unread)
        })}>Aggiorna esercizi</button>
      </details>`}
    </div>
    <div class="dock"><${ErrorNote}>${save.error}<//>
      <p class=${/non/.test(draft.status) ? 'warn' : 'sr'} role="status">${draft.status}</p>
      ${gone && html`<div class="undo" role="status"><span>${gone.text}</span><button class="link" onClick=${() => { gone.undo(); setGone(null) }}>Annulla</button></div>`}
      <div class="save">${checks > 0 && html`<button class="btn" onClick=${nextCheck}><${Icon} name="warning" />${checks} da verificare</button>`}
        <button class="btn act" disabled=${save.busy} onClick=${submit}>Salva scheda</button></div></div>
    ${wide && photos.length > 0 && html`<aside class="beside" aria-label="Foto della scheda"><${Sheet} ...${viewed ?? { photo: photos[0].id }} />${tools(viewed?.photo ?? photos[0].id)}</aside>`}
    ${!wide && viewed && html`<${Viewer} ...${viewed} onClose=${() => setViewed(null)}>${tools(viewed.photo)}<//>`}
  </main>`
}

// --- The photos -----------------------------------------------------------------------
/**
 * The sheet alone, or the whole photo until it is read. Browsers show again a picture already on the page without
 * asking for it, so before and after need two addresses.
 */
export const photoUrl = (id, read = true) => `/api/photos/${id}?${read ? 'foglio' : 'intera'}`

/** Photos of a sheet: a tap opens them. photos: [{ id, failed }]; onAdd(files) when others can join them. */
export function Photos({ photos, onOpen, onAdd }) {
  const adding = useAction()
  if (!photos.length && !onAdd) return null
  return html`<div class="photos">${photos.map((p, n) => html`<button key=${p.id} type="button" onClick=${() => onOpen({ photo: p.id })}>
      <img src=${photoUrl(p.id)} alt=${`Foto ${n + 1} della scheda, apri`} />${p.failed && html`<span class="warn"><${Icon} name="warning" />Non letta</span>`}</button>`)}
    ${onAdd && html`<label class="btn small ${adding.busy ? 'busy' : ''}"><${Icon} name="camera" />${adding.busy ? 'Caricamento' : 'Aggiungi foto'}
      <input type="file" accept="image/*" multiple disabled=${adding.busy} onChange=${(e) => e.target.files.length && adding.run(() => onAdd([...e.target.files]))} /></label>`}</div>
    <${ErrorNote}>${adding.error}<//>`
}

/** Room for the photo beside the list. */
function useWide() {
  const query = '(min-width: 1180px)'
  const [wide, setWide] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const change = () => setWide(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  return wide
}

/** A photo that a tap enlarges. box: the row to show, outlined. */
function Sheet({ photo, box }) {
  const [zoom, setZoom] = useState(Boolean(box))
  const frame = useRef(null)
  function settle() {
    const { current: el } = frame
    if (box && el) el.scrollTo(0, (box[1] + box[3] / 2) * el.scrollHeight - el.clientHeight / 2)
  }
  // A picture already loaded is there before the dialog is.
  useEffect(() => { requestAnimationFrame(settle) }, [photo, box?.join()])
  return html`<button type="button" ref=${frame} class=${`viewer ${zoom ? 'zoom' : ''}`} aria-label=${zoom ? 'Rimpicciolisci' : 'Ingrandisci'} onClick=${() => setZoom(!zoom)}>
    <span><img src=${photoUrl(photo)} alt="Foto della scheda" onLoad=${settle} />
      ${box && html`<i style=${{ left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${box[2] * 100}%`, height: `${box[3] * 100}%` }}></i>`}</span></button>`
}

export const Viewer = ({ onClose, children, ...view }) => html`<${Dialog} title="Foto della scheda" onClose=${onClose}><${Sheet} ...${view} />${children}<//>`

/** What can be done with a photo of a draft: read it again, or move it to the sheet it belongs to. */
function PhotoTools({ id, failed, alone, drafts, onDo, onDone }) {
  const [to, setTo] = useState('')
  const { busy, error, run } = useAction()
  const act = (path, body) => run(async () => { await onDo(() => api('POST', `photos/${id}/${path}`, body)); onDone() })
  return html`<${ErrorNote}>${error}<//>
    ${failed && html`<p>Lettura non riuscita.</p><button class="btn" disabled=${busy} onClick=${() => act('read', {})}>Rileggi foto</button>`}
    ${(!alone || drafts.length > 0) && html`<div class="weigh move"><${Field} label="Sposta in un’altra scheda"><select value=${to} onChange=${(e) => setTo(e.target.value)}>
        <option value="">Seleziona</option>
        ${!alone && html`<option value="nuova">Nuova bozza</option>`}
        ${drafts.map((d) => html`<option key=${d.id} value=${d.id}>${d.name}</option>`)}</select><//>
      <button class="btn" disabled=${busy || !to} onClick=${() => act('move', { draft: Number(to) || null })}>Sposta</button></div>`}`
}

/**
 * The row of the sheet an exercise was read from: a piece of the picture with all the rows, made by the reader.
 * view: its top, width and height as fractions of that picture, and the shape of the picture.
 */
function Strip({ photo, box, view: [top, width, height, shape], onView }) {
  // Short rows are not blown up more than this.
  const shown = Math.max(width, 0.6)
  return html`<button type="button" class="strip" aria-label="Apri la foto in questo punto" style=${{ aspectRatio: `${shown * shape} / ${height}` }} onClick=${() => onView({ photo, box })}>
    <img src=${`/api/photos/${photo}?righe`} alt="" style=${{ width: `${100 / shown}%`, transform: `translateY(${-top * 100}%)` }} /></button>`
}

// --- One exercise ---------------------------------------------------------------------------
/** "12-20" can be a range or two sets: one tap to say which. */
function Meaning({ item, onChange }) {
  const two = twoNumbers(item)
  if (!two) return null
  const [low, high] = two
  const reps = { repsMin: low, repsMax: high }
  return html`<${Choice} label=${`${low}-${high} indica`} name=${`meaning-${item.key}`} value=${Boolean(item.scheme)}
      options=${[[true, `2 serie: ${low} + ${high}`], [false, `Da ${low} a ${high} rip.`]]}
      onChange=${(apart) => onChange(apart ? { ...reps, scheme: two, sets: 2 } : { ...reps, scheme: null, sets: null })} />
    ${!item.scheme && !item.sets && html`<${Choice} label="Numero di serie" name=${`sets-${item.key}`} value=${item.sets} options=${[1, 2, 3, 4, 5].map((n) => [n, String(n)])} onChange=${(sets) => onChange({ sets })} />`}`
}

/**
 * The weights on the sheet: one field for each set when the repetitions change, one for each step when the weight goes
 * down within the set. The plus adds one; an added field left empty goes away. Enter goes to the next field.
 */
function Weights({ item, tip, equipment, onChange }) {
  const less = drops(item)
  const list = less ? [item.weights[0] ?? null, ...(item.drops ?? [])] : item.weights
  const base = less ? 1 + less : item.scheme?.length ?? 1
  const most = Math.max(base, mostWeights(item))
  const count = Math.min(most, Math.max(base, list.length))
  const at = (n) => list[n] ?? null
  const write = (all) => onChange(less ? { weights: all.slice(0, 1), drops: all.slice(1) } : { weights: all })
  const set = (n, kg) => write(Array.from({ length: Math.max(count, n + 1) }, (_, k) => (k === n ? kg : at(k))))
  const box = useRef(null)
  const added = useRef(false)
  const lastField = () => [...box.current.querySelectorAll('input')].at(-1)
  function add() {
    if (count > base && at(count - 1) === null) return lastField().focus()
    added.current = true
    set(count, null)
  }
  useLayoutEffect(() => {
    if (added.current) lastField().focus()
    added.current = false
  }, [count])
  // Leaving the page takes the focus away too, when the fields are already gone.
  const leave = (e) => { if (box.current && e.target === lastField() && count > base && at(count - 1) === null) write(list.slice(0, count - 1)) }
  const fill = fillers(item, tip, count, equipment)
  const hint = (n) => fill[n] ?? null
  const label = (n) => (less ? (n ? `Peso ${n + 1} a scalare, kg` : 'Primo peso, kg') : item.scheme ? `Serie ${n + 1}, ${item.scheme[n]} ripetizioni, kg` : count > 1 ? `Serie ${n + 1}, kg` : 'Peso in kg')
  function next(e) {
    if (e.key !== 'Enter') return
    const all = [...document.querySelectorAll('.weights input')]
    const field = all[all.indexOf(e.target) + 1]
    if (!field) return e.target.blur()
    field.focus({ preventScroll: true })
    field.closest('li').scrollIntoView({ block: 'center' })
  }
  return html`<div class="weights" ref=${box} role="group" onBlurCapture=${leave} aria-label=${`Pesi di ${item.label}`}>
    ${Array.from({ length: count }, (_, n) => html`<${NumberInput} key=${n} value=${at(n)} onChange=${(kg) => set(n, kg)} enterkeyhint="next" onKeyDown=${next}
      placeholder=${hint(n) !== null ? num(hint(n)) : '-'} class=${tip && hint(n) !== null ? 'tip' : ''} aria-label=${label(n)} />`)}
    ${count < most && html`<button type="button" class="more" aria-label="Aggiungi peso" onPointerDown=${(e) => e.preventDefault()} onClick=${add}><${Icon} name="plus" /></button>`}
    <span>kg</span><button type="button" class="chip" aria-pressed=${item.perSide} onClick=${() => onChange({ perSide: !item.perSide, sideGuessed: false, sideChosen: true })}>per lato</button></div>`
}

/** One exercise: what was read, the row of the sheet, its weights and, when in doubt, the likely answers. */
function Item({ item, tip, state, refresh, open, toggle, onView, onChange, follow, onPlace, onStep, ...actions }) {
  const others = (item.guesses ?? []).filter((g) => g.name !== item.name).slice(0, 3)
  const doubtName = doubts(item).name
  const notations = item.checkSets ? (item.setsGuesses ?? []).map((text) => ({ ...readNotation(text), hold: item.hold, text })).filter((r) => target(r) !== target(item)).slice(0, 3) : []
  const nameIs = (change) => onChange({ ...change, unknown: false, guesses: [], check: Boolean(item.checkSets) })
  const setsAre = ({ text, ...change }) => onChange({ ...change, checkSets: false, check: doubtName })
  const summary = [item.rest && `recupero ${item.rest} s`, item.linked && 'alternato', item.notes].filter(Boolean).join(', ')
  return html`<li id=${`item-${item.key}`} onFocusCapture=${follow && item.strip ? () => onView(item.strip) : undefined} class=${`${open ? 'open' : ''} ${item.check ? 'doubt' : ''}`}>
    <div class="head"><button class="item exercise" aria-expanded=${open} onClick=${toggle}>
      <span class=${doubtName ? 'unsure' : ''}>${item.label || 'Nuovo esercizio'}${summary && html`<small>${summary}</small>`}</span>
      <span class=${`reps ${item.checkSets ? 'unsure' : ''}`}><${Reps} item=${item} none="serie mancanti" /></span><${Icon} name="caret-down" /></button>
      <button type="button" class="grip" aria-label=${`Sposta ${item.label || 'esercizio'}: trascina, o frecce su e giù`} onPointerDown=${(e) => dragRow(e, onPlace)}
        onKeyDown=${(e) => { const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (by) { e.preventDefault(); onStep(by) } }}><${Icon} name="list" /></button></div>
    ${item.strip?.view && html`<${Strip} ...${item.strip} onView=${onView} />`}
    ${doubtName && !open && html`<div class="guesses" role="group" aria-label=${`Quale esercizio è ${item.label}?`}>
      <button class="chip yes" onClick=${() => nameIs({})}><${Icon} name="check" />${item.unknown ? 'Mantieni nome' : item.name}</button>
      ${others.map((g) => html`<button key=${g.name} class="chip" onClick=${() => nameIs({ label: g.label, name: g.name })}>${g.name}</button>`)}</div>`}
    ${item.checkSets && !open && (twoNumbers(item) && !(item.sets > 2)
      ? html`<div class="stack meaning"><${Meaning} item=${item} onChange=${(change) => onChange({ ...change, ...((change.sets ?? null) !== null && { checkSets: false, check: doubtName }) })} /></div>`
      : html`<div class="guesses" role="group" aria-label=${`Serie e ripetizioni di ${item.label}`}>
        <button class="chip yes" disabled=${!target(item)} onClick=${() => setsAre({})}><${Icon} name="check" />${target(item) || 'Serie mancanti'}</button>
        ${notations.map((r) => html`<button key=${r.text} class="chip" onClick=${() => setsAre(r)}>${target(r)}</button>`)}</div>`)}
    <${Weights} item=${item} tip=${tip} equipment=${item.equipment || state.exercises.find((e) => e.name === item.name)?.equipment} onChange=${onChange} />
    ${open && tip?.reason && html`<p class="hint why">${tip.reason}</p>`}
    ${open && html`<${ItemForm} item=${item} state=${state} refresh=${refresh} onChange=${onChange} ...${actions} onDone=${() => { onChange({ check: false, unknown: false, checkSets: false }); toggle() }} />`}
  </li>`
}

function ItemForm({ item, state, refresh, last, onChange, onSplit, onRemove, onDone }) {
  // By the name it had before, too: it can have been changed since the sheet was read.
  const known = state.exercises.find((e) => e.name.toLowerCase() === item.name.trim().toLowerCase()) ?? exactExercise(state.exercises, item.name)
  const custom = item.name.trim() && (!known || known.custom)
  const [searching, setSearching] = useState(false)
  function rename(label) {
    const same = exactExercise(state.exercises, label)
    // A name never seen is a new exercise, unless another one was already associated.
    const follows = !item.name || item.unknown || item.name === item.label
    onChange({ label, unknown: false, ...(same ? { name: same.name } : follows ? { name: label } : {}) })
  }
  const kind = { equipment: item.equipment || known?.equipment || 'macchina', muscle: item.muscle || known?.muscle || '' }
  const [notation, setNotation] = useState(target(item))
  const form = useRef(null)
  useEffect(() => { if (!item.label) form.current.querySelector('input').focus() }, [])
  // The shorthand in the field follows what is chosen below it.
  const choose = (change) => { onChange(change); setNotation(target({ ...item, ...change })) }
  const read = notation.trim() ? readNotation(notation) : { sets: null, repsMin: null, repsMax: null, scheme: null, timed: false, finish: null, hold: null }
  return html`<div class="form" ref=${form}>
    <${Field} label="Nome sulla scheda"><input value=${item.label} maxlength="80" onInput=${(e) => rename(e.target.value)} /><//>
    <${Field} label="Esercizio associato" hint=${known ? 'Unisce storico e pesi, anche con nomi diversi.' : 'Nuovo esercizio. Attrezzo e muscolo servono alla stima del peso.'}>
      <button type="button" class="pick" onClick=${() => setSearching(true)}>${item.name || 'Seleziona'}</button><//>
    ${searching && html`<${ExerciseSearch} title="Esercizio associato" state=${state} refresh=${refresh} onClose=${() => setSearching(false)}
      onPick=${({ exercise }) => { setSearching(false); onChange({ name: exercise.name, label: item.label || exercise.name, unknown: false, equipment: exercise.equipment, muscle: exercise.muscle }) }} />`}
    ${custom && html`<${KindFields} state=${state} value=${kind} onChange=${onChange} />`}
    <${Field} label="Serie e ripetizioni" error=${!read} hint=${read ? (target(read) !== notation.trim() && (target(read) || 'Non indicate')) : 'Formato non valido. Esempi: 4x6-8, 12+20, 8-6-4-8, 3x10 iso 2", 3x8+8 sc. 30%, 3x8+ES+ES, 2 a scalare'}>
      <input value=${notation} autocapitalize="off" autocomplete="off" onInput=${(e) => { setNotation(e.target.value); const r = readNotation(e.target.value); if (r) onChange(r) }} /><//>
    <${Meaning} item=${item} onChange=${choose} />
    <${Field} label="Recupero (s)"><${NumberInput} whole value=${item.rest} onChange=${(rest) => onChange({ rest })} /><//>
    ${!last && html`<label class="tick"><input type="checkbox" checked=${item.linked} onChange=${(e) => onChange({ linked: e.target.checked })} />Alternato con il successivo</label>`}
    <${Field} label="Note"><input value=${item.notes} maxlength="200" onInput=${(e) => onChange({ notes: e.target.value })} /><//>
    ${onSplit && html`<button class="link" onClick=${onSplit}><${Icon} name="plus" />Nuovo giorno da qui</button>`}
    <div class="tools">
      <button class="square" aria-label="Elimina esercizio" onClick=${onRemove}><${Icon} name="trash" /></button>
      <button class="btn small" disabled=${!read} onClick=${onDone}><${Icon} name="check" />Fatto</button>
    </div>
  </div>`
}
