import { html, useState, api, DateInput, Dialog, ErrorNote, Field, Icon, day, lasting, span, today, useAction } from './ui.js'
import { dayOf } from './shared.js'

// Times without training: added by hand, they tell where a sheet really ended, a chart has a gap and the weights start again lighter.

const DAY = 86_400_000
const said = ({ startedOn, endedOn }) => `Dal ${day(startedOn)} al ${day(endedOn)}`

/** "Pausa, 13 mesi" and its days, between the sheets, the workouts or the sessions of an exercise. */
export const PauseText = ({ pause }) => html`Pausa, ${span(pause.startedOn, pause.endedOn)}<small>${said(pause)}</small>`

/** The same among the sheets, where it can be changed. */
export const PauseRow = ({ pause, onOpen }) => html`<li><button type="button" class="pause" onClick=${() => onOpen(pause)}>
  <span class="thumb"><${Icon} name="pause" /></span><span><${PauseText} pause=${pause} /></span><${Icon} name="pencil-simple" /></button></li>`

/** How long the pauses were between two days, as text; null when there was none. */
export function pausedIn(pauses, from, to) {
  const days = pauses.reduce((n, p) => n + Math.max(0, Date.parse(p.endedOn < to ? p.endedOn : to) - Date.parse(p.startedOn > from ? p.startedOn : from)) / DAY, 0)
  return days ? lasting(days) : null
}

/** The last day of training, when it was long ago and nobody has noted a pause since. */
function lastDay({ lastByDay, pauses }) {
  const last = Object.values(lastByDay).sort().at(-1)
  if (!last || Date.now() - new Date(last) < 14 * DAY) return null
  const from = dayOf(new Date(last))
  return pauses.some((p) => p.endedOn > from) ? null : from
}

/** pause: null for a new one. */
export function PauseDialog({ pause, state, refresh, onClose }) {
  const [from, setFrom] = useState(() => pause?.startedOn ?? lastDay(state))
  const [chosen, setTo] = useState(pause?.endedOn ?? null)
  // Until it is chosen: when the next sheet began, or today.
  const to = chosen ?? (from && (state.plans.map((p) => p.startedOn).filter((d) => d > from).sort()[0] ?? today()))
  const { busy, error, run } = useAction()
  const act = (...request) => run(async () => { await api(...request); await refresh().catch(() => {}); onClose() })
  return html`<${Dialog} title=${pause ? 'Pausa' : 'Aggiungi pausa'} onClose=${onClose}>
    <p>Periodo senza palestra. Grafici e pesi suggeriti ne tengono conto.</p>
    <div class="pair"><${Field} label="Dal"><${DateInput} value=${from} onChange=${setFrom} /><//>
      <${Field} label="Al"><${DateInput} value=${to} onChange=${setTo} /><//></div>
    ${from && to > from && html`<p class="hint">${span(from, to)}</p>`}
    <${ErrorNote}>${error}<//>
    <div class=${pause ? 'pair' : 'stack'}>${pause && html`<button class="btn danger" disabled=${busy} onClick=${() => act('DELETE', `pauses/${pause.id}`)}>Elimina</button>`}
      <button class="btn act" disabled=${busy || !from || !to} onClick=${() => act(pause ? 'PUT' : 'POST', pause ? `pauses/${pause.id}` : 'pauses', { startedOn: from, endedOn: to })}>${pause ? 'Salva' : 'Aggiungi'}</button></div>
  <//>`
}
