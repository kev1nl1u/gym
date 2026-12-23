import {
  html, useState, api, Icon, ErrorNote, NumberInput, DateInput, Top, Field, Choice, useAction, num, day, today,
} from './ui.js'
import { LineChart } from './chart.js'

export function Profile({ state, setState }) {
  const { body, settings } = state
  const [kg, setKg] = useState(null)
  const [date, setDate] = useState(today())
  const weigh = useAction()
  const prefs = useAction()
  const last = body.at(-1)

  const setPref = (change) => {
    const before = settings
    setState({ ...state, settings: { ...settings, ...change } })
    prefs.run(async () => {
      try { await api('PUT', 'settings', { ...settings, ...change }) } catch (err) {
        setState({ ...state, settings: before })
        throw err
      }
    })
  }

  return html`<main class="page">
    <${Top} title="Profilo" />
    <section class="block"><h2>Massa corporea</h2>
      ${last
        ? html`<${LineChart} measures=${body.map((b) => ({ date: `${b.date}T12:00`, value: b.kg }))} unit="kg" label="Massa corporea" />`
        : html`<p class="hint">Usata per stimare il peso dei nuovi esercizi.</p>`}
      <form class="weigh" onSubmit=${(e) => { e.preventDefault(); weigh.run(async () => { setState({ ...state, body: await api('POST', 'body', { date, kg }) }); setKg(null) }) }}>
        <${Field} label="Massa, kg"><${NumberInput} value=${kg} onChange=${setKg} /><//>
        <${Field} label="Giorno"><${DateInput} value=${date} onChange=${setDate} /><//>
        <button class="btn act" disabled=${weigh.busy || !kg}>Salva</button>
      </form>
      <${ErrorNote}>${weigh.error}<//>
      ${body.length > 0 && html`<details><summary>Tutte le misure</summary>
        <ul class="items">${[...body].reverse().map((b) => html`<li key=${b.date}><span class="item"><span>${num(b.kg)} kg<small>${day(`${b.date}T12:00`)}</small></span>
          <button class="square" aria-label=${`Elimina la misura del ${day(`${b.date}T12:00`)}`} disabled=${weigh.busy} onClick=${() => weigh.run(async () => setState({ ...state, body: await api('DELETE', `body?date=${b.date}`) }))}><${Icon} name="trash" /></button></span></li>`)}</ul></details>`}
    </section>
    <section class="block"><h2>Suggerimenti</h2>
      <${Choice} label="Sesso" name="sex" value=${settings.sex} options=${[['m', 'Uomo'], ['f', 'Donna']]} onChange=${(sex) => setPref({ sex })} />
      <${Choice} label="Esperienza" name="level" value=${settings.level} options=${[['principiante', 'Principiante'], ['intermedio', 'Intermedio'], ['avanzato', 'Avanzato']]} onChange=${(level) => setPref({ level })} />
      <${ErrorNote}>${prefs.error}<//>
      <p class="hint">Peso calcolato dall’ultima seduta. Nuovi esercizi: stima da schede precedenti, esercizi simili o massa corporea.</p>
    </section>
    <p class="aside"><a class="link" href="https://auth.example.com/oauth2/sign_out?rd=https%3A%2F%2Fgym.example.com%2F"><${Icon} name="sign-out" />Esci</a></p>
  </main>`
}
