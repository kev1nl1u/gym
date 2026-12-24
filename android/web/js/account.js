import { html, useEffect, useState, Choice, Dialog, ErrorNote, Icon, ago, hour, plural, useAction } from './ui.js'
import { android, answer, on, once } from './native.js'

// In place of public/js/account.js: on the phone there is no login, but the data are all here and have to be kept safe.

/** What the app says about itself, see Bridge.status(). */
export function useStatus() {
  const [status, set] = useState(() => answer(android.status()))
  useEffect(() => on('status', set), [])
  return status
}

/** Asks the phone for something that ends in its own windows. The answer is { error } when it went wrong, {} after a no. */
async function start(what, ...given) {
  const end = once(what)
  android[what](...given)
  const { error, ...done } = await end
  if (error) throw new Error(error)
  return done
}

/** A copy chosen to take the place of the data, once it is confirmed. */
function Restore({ found, onClose }) {
  const { busy, error, run } = useAction()
  const inside = [plural(found.plans, 'scheda', 'schede'), plural(found.workouts, 'allenamento', 'allenamenti'), plural(found.photos, 'foto', 'foto')].join(', ')
  return html`<${Dialog} title="Ripristinare la copia?" onClose=${onClose}>
    <p>${inside}, ${ago(found.at)} alle ${hour(found.at)}.</p>
    <p>I dati attuali verranno sostituiti.</p>
    <${ErrorNote}>${error}<//>
    <div class="pair"><button class="btn" onClick=${onClose}>Annulla</button>
      <button class="btn act" disabled=${busy} onClick=${() => run(() => start('restore'))}>Ripristina</button></div>
  <//>`
}

/** The button that opens a copy, and what follows. */
function useRestore() {
  const [found, setFound] = useState(null)
  const { busy, error, run } = useAction()
  const choose = () => run(async () => { const copy = await start('chooseCopy'); if (copy.at) setFound(copy) })
  return { busy, error, choose, dialog: found && html`<${Restore} found=${found} onClose=${() => setFound(null)} />` }
}

function Copies() {
  const { folder, copied, failed, google } = useStatus()
  const { busy, error, run } = useAction()
  const restore = useRestore()
  return html`<section class="block copies"><h2>Copie di sicurezza</h2>
    <p class="hint">Dati e foto restano su questo telefono: una copia li protegge da guasti e disinstallazione.</p>
    <div class="item"><span>Copia in una cartella<small>${folder
      ? html`${folder}${copied ? `, ultima copia ${ago(copied)} alle ${hour(copied)}` : ', copia in corso'}`
      : 'Automatica dopo ogni modifica, con le foto'}</small></span>
      ${folder ? html`<button class="square" aria-label="Disattiva la copia in una cartella" onClick=${() => android.forgetFolder()}><${Icon} name="x" /></button>`
        : html`<button class="btn small" disabled=${busy} onClick=${() => run(() => start('chooseFolder'))}>Scegli</button>`}</div>
    <${ErrorNote} retry=${failed && (() => android.copyNow())}>${error ?? failed}<//>
    <${Choice} label="Backup Google del telefono, senza foto" name="google" value=${google} options=${[[true, 'Sì'], [false, 'No']]} onChange=${(yes) => android.setGoogle(yes)} />
    <div class="pair"><button class="btn small" disabled=${busy} onClick=${() => run(() => start('exportCopy'))}>Esporta</button>
      <button class="btn small" disabled=${restore.busy} onClick=${restore.choose}>Ripristina</button></div>
    <${ErrorNote}>${restore.error}<//>${restore.dialog}</section>`
}

const UPDATE = { checking: 'Controllo in corso', latest: 'Nessun aggiornamento', loading: 'Scaricamento in corso', page: 'Aggiornamento pronto: attivo dalla prossima schermata', failed: 'Controllo non riuscito. Verifica la connessione' }
/** A new app, that the browser downloads and Android installs. */
export const newVersion = (size) => `Nuova versione, ${Math.round(size / 1e6)}\u00a0MB`

function Version() {
  const { app, update, size } = useStatus()
  const [text, setText] = useState(null)
  const show = async (file) => setText(await (await fetch(file)).text())
  return html`<section class="block"><h2>App</h2>
    <div class="item"><span>Versione ${app}<small role="status">${update === 'app' ? `${newVersion(size)}. Dopo lo scaricamento apri il file` : UPDATE[update] ?? 'Aggiornamenti automatici'}</small></span>
      ${update === 'app' ? html`<button class="btn small act" onClick=${() => android.getUpdate()}>Scarica</button>`
        : html`<button class="btn small" disabled=${['checking', 'loading'].includes(update)} onClick=${() => android.checkUpdates()}>Cerca</button>`}</div>
    <p class="aside"><button class="link" onClick=${() => show('/licenze.txt')}>Licenze</button></p>
    ${text !== null && html`<${Dialog} title="Licenze" onClose=${() => setText(null)}><pre class="licences">${text}</pre>
      <p class="aside"><button class="link" onClick=${() => show('/notices.txt')}>Testi completi</button></p><//>`}</section>`
}

/** The bottom of the profile. */
export const Account = () => html`<${Copies} /><${Version} />`

/** Here nothing is in the way: the data are on the phone. */
export const Trouble = () => null

/** Under the first screen of an app without sheets. */
export function FirstSteps() {
  const { busy, error, choose, dialog } = useRestore()
  return html`<section class="block"><h2>Prima di iniziare</h2>
    <p class="hint">Sesso, esperienza e massa corporea servono a stimare i pesi dei nuovi esercizi.</p>
    <p class="aside"><a class="link" href="#/profilo">Completa il profilo</a><button class="link" disabled=${busy} onClick=${choose}>Ripristina una copia</button></p>
    <${ErrorNote}>${error}<//>${dialog}</section>`
}
