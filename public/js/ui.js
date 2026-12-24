import { html, useEffect, useRef, useState } from '../vendor/preact.js'
import { api, onReturn } from './api.js'
import { dayOf, lighter, targetParts } from './shared.js'

export * from '../vendor/preact.js'
export { api } from './api.js'
export { arrange, drops, goal, held, lighter, lookUp, moveItem, moveTurn, plain, planName, sameName, stepFor, target, targetParts, turnsOf, twoNumbers, UNDATED, weightFor } from './shared.js'

// --- Text ----------------------------------------------------------------------
const decimal = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2, useGrouping: false })
const grouped = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' })
export const num = (n) => decimal.format(n)
export const big = (n) => grouped.format(n)
export const parseNum = (s) => {
  const n = Number(String(s).trim().replace(',', '.'))
  return String(s).trim() === '' || !Number.isFinite(n) ? null : n
}

const dayMonthYear = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' })
/** "18:05" */
export const hour = (d) => new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(new Date(d))
/** "15/07/2022" */
export const day = (d) => dayMonthYear.format(new Date(d))
/** The other way round, "15/7/22" too: "2022-07-15", or null when there is no such day. */
export function parseDay(text) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(text.trim())
  if (!m) return null
  const iso = `${m[3].padStart(4, '20')}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  const time = new Date(`${iso}T00:00Z`)
  return Number.isNaN(time.getTime()) || time.toISOString().slice(0, 10) !== iso ? null : iso
}
export function ago(d) {
  const midnight = (x) => new Date(x).setHours(0, 0, 0, 0)
  const n = Math.round((midnight(Date.now()) - midnight(d)) / 86_400_000)
  return n <= 0 ? 'oggi' : n === 1 ? 'ieri' : n < 30 ? `${n} giorni fa` : `il ${day(d)}`
}
/** "3 giorni", "7 settimane", "5 mesi" */
export const lasting = (days) => (days < 14 ? plural(days, 'giorno', 'giorni') : days < 120 ? plural(Math.round(days / 7), 'settimana', 'settimane') : plural(Math.round(days / 30.4), 'mese', 'mesi'))
export const span = (from, to = today()) => lasting(Math.max(1, Math.round((new Date(to) - new Date(from)) / 86_400_000)))
export const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
/** Local calendar day, as stored for the body mass. */
export const today = () => dayOf()

export const isBodyweight = (i, weight) => (i.equipment === 'corpo' || i.timed) && !weight

// --- Components ----------------------------------------------------------------
// Beside this file, so that it is of the same version.
const SPRITE = new URL('../icons/sprite.svg', import.meta.url).pathname
export const Icon = ({ name }) => html`<svg class="icon" aria-hidden="true"><use href=${`${SPRITE}#${name}`} /></svg>`

/** A picture that may not come, without a network: then what is inside takes its place. */
export function Picture({ children, ...props }) {
  const [gone, setGone] = useState(false)
  useEffect(() => setGone(false), [props.src])
  return gone ? children : html`<img ...${props} onError=${() => setGone(true)} />`
}

export const ErrorNote = ({ children, retry }) => children && html`<div class="note" role="alert">
  <${Icon} name="warning" /><p>${children}</p>${retry && html`<button class="btn" onClick=${retry}>Riprova</button>`}
</div>`

/** Placeholder rows with the shape of the list being loaded. */
export const Loading = ({ rows = 5 }) => html`<div class="loading" role="status" aria-label="Caricamento">
  ${Array.from({ length: rows }, () => html`<span></span>`)}
</div>`

/** To another screen, at once: what was changed just before is drawn there and not here. */
export function go(hash) {
  location.hash = hash
  dispatchEvent(new Event('hashchange'))
}

const left = new Map()
/** Remembers how a screen is while one of its links is followed: { top, ... }. */
export const leave = (screen, how) => left.set(screen, how)
/** How it was left: going back finds it so, once. */
export function comeBack(screen) {
  const how = left.get(screen) ?? null
  left.delete(screen)
  return how
}
/** The page scrolled as it was, the first time that what is on it is loaded. box: something on the page. */
export function useScrollBack(box, how, ready) {
  const top = useRef(how?.top)
  useEffect(() => {
    if (!ready || !top.current) return
    const page = box.current?.closest('main')
    if (page) page.scrollTop = top.current
    top.current = null
  }, [ready])
}

/** Loads data for a screen, again when somebody comes back to it; `reload` keeps the old data on screen meanwhile. */
export function useLoad(load, deps) {
  const [state, set] = useState({ data: null, error: null })
  // Only the last answer counts, and none once the data were changed here.
  const turn = useRef(0)
  // quiet: nobody asked for it, and what is on the screen is still good.
  const run = (quiet) => {
    const mine = ++turn.current
    load().then((data) => mine === turn.current && set({ data, error: null }), (err) => mine === turn.current && set((s) => (quiet && s.data ? s : { ...s, error: err.message })))
  }
  useEffect(() => {
    set({ data: null, error: null })
    run()
    const leave = onReturn(() => run(true))
    return () => { leave(); turn.current++ }
  }, deps)
  return { ...state, reload: () => run(), setData(data) { turn.current++; set({ data, error: null }) } }
}

/** Runs an action once at a time, keeping its error for the screen. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const run = async (fn) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try { await fn() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return { busy, error, run, setError }
}

/** Keeps the screen on while something has to stay in sight. */
export function useWakeLock(on = true) {
  useEffect(() => {
    if (!on) return
    let lock
    const ask = async () => {
      if (document.visibilityState !== 'visible') return
      try { lock = await navigator.wakeLock?.request('screen') } catch { /* battery saver: not essential */ }
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      document.removeEventListener('visibilitychange', ask)
      lock?.release()
    }
  }, [on])
}

/** Numeric input that accepts the Italian comma and keeps what is being typed. */
export function NumberInput({ value, onChange, whole, fit, ...props }) {
  const [draft, setDraft] = useState(null)
  const formatted = value === null || value === undefined ? '' : num(value)
  const shown = draft !== null && parseNum(draft) === (value ?? null) ? draft : formatted
  const input = html`<input type="text" inputmode=${whole ? 'numeric' : 'decimal'} autocomplete="off" enterkeyhint="done" value=${shown}
    onFocus=${(e) => { setDraft(shown); e.target.select() }}
    onInput=${(e) => {
      const text = e.target.value.replace(whole ? /\D/g : /[^\d.,]/g, '')
      e.target.value = text
      setDraft(text)
      onChange(parseNum(text))
    }}
    onBlur=${() => setDraft(null)}
    onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} ...${props} />`
  // `fit`: the input is as wide as its number, like normal text.
  return fit ? html`<span class="fit"><span aria-hidden="true">${shown || '0'}</span>${input}</span>` : input
}

/** A day as gg/mm/aaaa, whatever the language of the phone; the button opens its calendar. value: "2022-07-15", or null when there is none yet. */
export function DateInput({ value, max = today(), onChange }) {
  const [draft, setDraft] = useState(null)
  const shown = draft ?? (value ? day(value) : '')
  const right = (iso) => iso && iso <= max
  function type(e) {
    let text = e.target.value.replace(/[^\d/]/g, '').slice(0, 10)
    // The numeric keyboard has no slash: it comes by itself, but not while deleting.
    if (text.length > shown.length && /^(\d\d|\d\d?\/\d\d)$/.test(text)) text += '/'
    e.target.value = text
    setDraft(text)
    if (text.length === 10 && right(parseDay(text))) onChange(parseDay(text))
  }
  function leave() {
    const iso = draft === null ? null : parseDay(draft)
    if (right(iso) && iso !== value) onChange(iso)
    setDraft(null)
  }
  const wrong = draft?.length === 10 && !right(parseDay(draft))
  return html`<span class="date"><input type="text" inputmode="numeric" autocomplete="off" placeholder="gg/mm/aaaa" aria-invalid=${wrong} value=${shown}
      onFocus=${(e) => e.target.select()} onInput=${type} onBlur=${leave} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} />
    <span><${Icon} name="calendar-blank" /><input type="date" tabindex="-1" aria-label="Apri il calendario" value=${value} max=${max}
      onClick=${(e) => { try { e.target.showPicker() } catch { /* it opens by itself */ } }} onChange=${(e) => { if (e.target.value) { setDraft(null); onChange(e.target.value) } }} /></span></span>`
}

/** One number with its two buttons, and to type over. by: how much each of them changes it; names: what they do. */
export const Stepper = ({ label, names, by = [1, 1], least = 0, most, value, onChange, ...props }) => html`<div class="stepper" role="group" aria-label=${label}><span>${label}</span>
  <button type="button" class="btn" aria-label=${names[0]} disabled=${(value ?? 0) <= least} onClick=${() => onChange(Math.max(least, tidy(value - by[0])))}><${Icon} name="minus" /></button>
  <${NumberInput} aria-label=${label} value=${value} onChange=${(n) => onChange(n && Math.min(n, most))} ...${props} />
  <button type="button" class="btn" aria-label=${names[1]} disabled=${value >= most} onClick=${() => onChange(Math.min(most, tidy((value ?? 0) + by[1])))}><${Icon} name="plus" /></button></div>`
const tidy = (n) => Math.round(n * 100) / 100

/** What is counted in a set, with what its two buttons do. */
export const counted = (timed) => (timed ? { label: 'Secondi', by: 5, names: ['Togli 5 secondi', 'Aggiungi 5 secondi'] } : { label: 'Ripetizioni', by: 1, names: ['Togli una ripetizione', 'Aggiungi una ripetizione'] })

export const Field = ({ label, hint, error, children }) => html`<label class=${`field ${error ? 'wrong' : ''}`}><span>${label}</span>${children}${hint && html`<small>${hint}</small>`}</label>`

/** Equipment and muscle of an exercise that is not in the built-in list. */
export const KindFields = ({ state, value, onChange }) => html`<div class="pair">
  <${Field} label="Attrezzo"><select value=${value.equipment} onChange=${(e) => onChange({ ...value, equipment: e.target.value })}>${state.equipment.map((x) => html`<option key=${x} value=${x} selected=${x === value.equipment}>${x === 'corpo' ? 'corpo libero' : x}</option>`)}</select><//>
  <${Field} label="Muscolo"><select value=${value.muscle} onChange=${(e) => onChange({ ...value, muscle: e.target.value })}>${!value.muscle && html`<option value="">Seleziona</option>`}${state.muscles.map((x) => html`<option key=${x} value=${x} selected=${x === value.muscle}>${x}</option>`)}</select><//>
</div>`

/** One choice out of a few, as radio buttons. */
export const Choice = ({ label, name, value, options, onChange }) => html`<fieldset class="choice">
  <legend>${label}</legend>
  <div>${options.map(([v, text]) => html`<label key=${v}><input type="radio" name=${name} value=${v} checked=${v === value} onChange=${() => onChange(v)} /><span>${text}</span></label>`)}</div>
</fieldset>`

export function Dialog({ title, onClose, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return html`<dialog ref=${ref} aria-labelledby="dialog-title" onCancel=${(e) => { e.preventDefault(); onClose() }}
    onClick=${(e) => e.target === ref.current && onClose()}>
    <div class="dialog">
      <header><h2 id="dialog-title">${title}</h2><button class="square" aria-label="Chiudi" onClick=${onClose}><${Icon} name="x" /></button></header>
      ${children}
    </div>
  </dialog>`
}

/** Title bar of a screen. `back` is the hash of the previous one. */
export const Top = ({ title, back, children }) => html`<header class="top">
  ${back && html`<a class="square" href=${back} aria-label="Indietro"><${Icon} name="caret-left" /></a>`}
  <h1>${title}</h1>${children}
</header>`

/** Leaves a day for later: its weights are still to be found, and nothing in it has to be checked yet. */
export const Todo = ({ on, ...props }) => html`<button type="button" class="chip todo" aria-pressed=${Boolean(on)} ...${props}>Da definire</button>`

/** What is still to be checked about an exercise: { name, sets }. */
export const doubts = (i) => ({ name: Boolean(i?.check && (i.unknown || i.guesses?.length || !i.checkSets)), sets: Boolean(i?.check && i.checkSets) })

/** Sets and repetitions of an exercise, the column in the middle of every list; what goes on after a set is below them. */
export function Reps({ item, none = '' }) {
  const [sets, more] = targetParts(item)
  return html`<b>${sets || none}</b>${more && html`<small>${more}</small>`}`
}

/** The weights of an exercise: one number, or one per set when they differ. The unit stays beside the last one. */
export function Kilos({ weights, perSide }) {
  const all = weights.map(num)
  const list = new Set(all).size === 1 ? all.slice(0, 1) : all
  return html`${list.length > 1 && html`<b>${list.slice(0, -1).join(' ')} </b>`}<span class="whole"><b>${list.at(-1)}</b> <small>${perSide ? 'kg/lato' : 'kg'}</small></span>`
}

/** "poi 25, 20 kg": the lighter weights that follow in the same set, when they were noted. */
export const andThen = (i) => i.finish?.weights?.length > 0 && `poi ${lighter(i, i.last ? Math.max(...i.last.sets.map((s) => s.weight)) : null).map(num).join(', ')} kg`

/** The name written on the sheet, with its notes below. A tap shows the standard exercise it stands for. */
export function Named({ item, children, ...props }) {
  const [open, setOpen] = useState(false)
  return html`<button type="button" class="name" aria-expanded=${open} onClick=${() => setOpen(!open)} ...${props}>${item.label}${open && html`<small class="standard">${item.name}</small>`}${children && html`<small>${children}</small>`}</button>`
}
