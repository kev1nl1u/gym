import { html, useEffect, useState, api, Icon, ErrorNote, Loading, Field, Stepper, useLoad, day, num, plural, weightFor } from './ui.js'
import { ExerciseSearch } from './exercises.js'

// The weight to use today on any exercise, for the sets and repetitions wanted. The strengths come from server/forecast.js.

const LADDER = [4, 6, 8, 10, 12, 15]
// Half of the guesses made on the owner's sheets were closer than this: see the README.
const OFF = { left: 10, never: 20 }

export const onSheet = (plan) => (/^scheda/i.test(plan) ? plan : `scheda ${plan}`)

/** What the strength on an exercise left for a while was judged from; names: of the ones most like it, when it was never done. */
export function judged({ others, names }, muscle) {
  if (names) return names.length ? `da ${names.join(' e ')}` : `dagli altri esercizi di ${muscle}`
  return `dai progressi degli altri esercizi${others ? `, ${others} di ${muscle}` : ''}`
}

export function Calculator({ state }) {
  const { data, error, reload } = useLoad(() => api('GET', 'strengths'), [])
  const [id, setId] = useState(() => Number(sessionStorage.getItem('exercise')) || state.trained[0])
  const [[sets, reps], setWork] = useState(() => JSON.parse(sessionStorage.getItem('work')) ?? [4, 8])
  const [searching, setSearching] = useState(false)
  useEffect(() => { if (sets && reps) sessionStorage.setItem('work', JSON.stringify([sets, reps])) }, [sets, reps])

  if (!data) return error ? html`<${ErrorNote} retry=${reload}>${error}<//>` : html`<${Loading} />`
  const known = new Map(state.exercises.map((e) => [e.id, e]))
  const list = data.filter((s) => known.has(s.id)).map((s) => ({ ...s, ...known.get(s.id) }))
  const chosen = list.find((s) => s.id === id) ?? list.find((s) => s.last)
  if (!chosen) return html`<p class="empty">Nessun dato disponibile. Servono i pesi di almeno una scheda o di un allenamento.</p>`

  const ready = sets > 0 && reps > 0
  const weigh = (s, r = reps) => weightFor(s, s.equipment, sets, r)
  const isGuess = (s) => !s.last || s.others !== null
  const kg = ready ? weigh(chosen) : null
  // The same weight in the other words: what is on the bar, or how much it is on the whole.
  const whole = chosen.perSide ? 2 * kg + chosen.bar : kg
  const other = !kg ? null : chosen.perSide ? `Totale ${num(whole)} kg${chosen.bar ? `, bilanciere da ${chosen.bar} kg compreso` : ''}.`
    : chosen.bar && kg > chosen.bar ? `${num((kg - chosen.bar) / 2)} kg per lato, con bilanciere da ${chosen.bar} kg.` : null
  const alike = list.filter((s) => s.muscle === chosen.muscle && s.id !== chosen.id).sort((a, b) => a.name.localeCompare(b.name, 'it'))
  const rows = (some) => html`<ul class="rows exercises">${some.map((s) => html`<li key=${s.id}><button onClick=${(e) => { choose(s.id); e.currentTarget.closest('main').scrollTop = 0 }}>
    <span>${s.name}${s.last && html`<small>${s.last.plan ? onSheet(s.last.plan) : day(s.last.date)}${isGuess(s) ? ', stima' : ''}</small>`}</span>
    <b class=${isGuess(s) ? 'unsure' : ''}>${num(weigh(s))} <small>${s.perSide ? 'kg/lato' : 'kg'}</small></b></button></li>`)}</ul>`
  function choose(next) {
    setId(next)
    sessionStorage.setItem('exercise', next)
  }
  return html`
    ${searching && html`<${ExerciseSearch} title="Esercizio" state=${state} only=${list.map((s) => s.id)} create=${false} none="Nessun risultato. Gli esercizi a corpo libero non hanno un peso." onClose=${() => setSearching(false)}
      onPick=${({ exercise }) => { setSearching(false); choose(exercise.id) }} />`}
    <div class="filters"><${Field} label="Esercizio"><button type="button" class="pick" onClick=${() => setSearching(true)}>${chosen.name}</button><//>
      <div class="pair"><${Stepper} label="Serie" names=${['Togli una serie', 'Aggiungi una serie']} whole maxlength="2" least=${1} most=${10} value=${sets} onChange=${(n) => setWork([n, reps])} />
        <${Stepper} label="Ripetizioni" names=${['Togli una ripetizione', 'Aggiungi una ripetizione']} whole maxlength="2" least=${1} most=${30} value=${reps} onChange=${(n) => setWork([sets, n])} /></div></div>
    <section class="result" aria-live="polite">
      <p class=${`huge ${isGuess(chosen) ? 'unsure' : ''}`}>${ready ? num(kg) : '-'}<i>${chosen.perSide ? 'kg/lato' : 'kg'}</i></p>
      ${other && html`<p>${other}</p>`}
      ${isGuess(chosen) && html`<p class="hint"><${Icon} name="warning" /><span>${chosen.last ? 'Stima' : 'Mai fatto: stima'} ${judged(chosen, chosen.muscle)}. Scarto tipico ${chosen.last ? OFF.left : OFF.never}%.</span></p>`}
      ${chosen.last && html`<p class="hint"><span>Ultima volta: ${[chosen.last.plan ? onSheet(chosen.last.plan) : day(chosen.last.date), ...chosen.last.text.split(', ')].map((part, n) => html`${n > 0 && ', '}<span class="whole">${part}</span>`)}.</span></p>`}
    </section>
    ${ready && html`<div class="ladder" role="group" aria-label=${`Peso per altre ripetizioni, ${plural(sets, 'serie', 'serie')}`}>${LADDER.map((r) => html`<button type="button" key=${r} aria-pressed=${r === reps} onClick=${() => setWork([sets, r])}>
        <span>${r} rip.</span><b>${num(weigh(chosen, r))}</b></button>`)}</div>
      <section class="block"><h2>Altri esercizi di ${chosen.muscle}, ${sets} × ${reps}</h2>${rows(alike.filter((s) => s.last))}</section>
      ${alike.some((s) => !s.last) && html`<section class="block"><h2>Mai fatti</h2>${rows(alike.filter((s) => !s.last))}</section>`}`}`
}
