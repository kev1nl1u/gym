import { html, useEffect, useState, Dialog, Icon, plural } from './ui.js'
import { connection, forget } from './api.js'
import { useInstall } from './install.js'
import { useWorkouts, workouts } from './workouts.js'

// What is different on the site and on the phone (android/web/js/account.js).

const OUT = 'https://auth.example.com/oauth2/sign_out?rd=https%3A%2F%2Fgym.example.com%2F'

/** Sets of all the workouts that the server does not have yet. */
const waiting = (list) => list.reduce((n, w) => n + w.sets.filter((s) => !s.sent).length, 0)

/** The bottom of the profile. */
export function Account() {
  const { install } = useInstall()
  const lost = waiting(useWorkouts())
  const [asking, setAsking] = useState(false)
  async function leave() {
    for (const { uid } of workouts.list()) workouts.forget(uid)
    localStorage.removeItem('prepared')
    await forget().catch(() => {})
    location.href = OUT
  }
  return html`<p class="aside">${install && html`<button class="link" onClick=${install}><${Icon} name="download-simple" />Installa app</button>`}
    <button class="link" onClick=${() => (lost ? setAsking(true) : leave())}><${Icon} name="sign-out" />Esci</button></p>
    ${asking && html`<${Dialog} title="Uscire?" onClose=${() => setAsking(false)}>
      <p>${plural(lost, 'serie non ancora inviata andrà persa', 'serie non ancora inviate andranno perse')}.</p>
      <div class="pair"><button class="btn" onClick=${() => setAsking(false)}>Annulla</button><button class="btn danger" onClick=${leave}>Esci</button></div><//>`}`
}

/** Under the first screen of an app without sheets. */
export const FirstSteps = () => null

const WHAT = { offline: 'Senza rete', server: 'Server non raggiungibile', login: 'Accesso scaduto' }
/** What is in the way of the server, and what is waiting for it. Above the tabs, or in the dock of a workout. training: where a workout can be done. */
export function Trouble({ training }) {
  const [trouble, setTrouble] = useState(connection.now)
  useEffect(() => { setTrouble(connection.now()); return connection.watch(setTrouble) }, [])
  const sets = waiting(useWorkouts())
  if (!trouble) return null
  const then = sets ? `${plural(sets, 'serie', 'serie')} da inviare` : training ? 'le serie restano su questo dispositivo' : 'ultimi dati salvati'
  // The page itself has to go to the login: public/sw.js does not answer in its place.
  return html`<p class="trouble" role="status"><${Icon} name=${trouble === 'login' ? 'sign-in' : 'wifi-slash'} /><span>${WHAT[trouble]}: ${then}</span>
    ${trouble === 'login' && html`<button class="link" onClick=${() => { location.href = '/?accesso' }}>Accedi</button>`}</p>`
}
