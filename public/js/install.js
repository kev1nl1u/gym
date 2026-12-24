import { html, useEffect, useState, Icon } from './ui.js'

/** What the app needs from the browser besides this page: a copy of its files, for when the network is missing. */
export function setUp() {
  // Back from the login: the next time the page can come from that copy.
  if (location.search) history.replaceState(null, '', location.pathname + location.hash)
  navigator.serviceWorker?.register('/sw.js')
}

// The browser says when the app can be installed on this device, and opens its own window only after a tap. It never says so
// inside the app once installed.

const CLOSED = 'install-closed'
let state = { offer: null, closed: Boolean(localStorage.getItem(CLOSED)) }
const watchers = new Set()
const change = (part) => { state = { ...state, ...part }; watchers.forEach((w) => w(state)) }
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); change({ offer: e }) })
addEventListener('appinstalled', () => change({ offer: null }))

function close() {
  localStorage.setItem(CLOSED, '1')
  change({ closed: true })
}

/** install: opens the window of the browser that installs the app, null when there is nothing to install; closed: the banner was refused. */
export function useInstall() {
  const [{ offer, closed }, setNow] = useState(state)
  useEffect(() => {
    watchers.add(setNow)
    setNow(state)
    return () => watchers.delete(setNow)
  }, [])
  const install = offer && (async () => {
    // Every offer is good for one time; after a no the browser can make another at once.
    change({ offer: null })
    await offer.prompt()
    if ((await offer.userChoice).outcome === 'dismissed') close()
  })
  return { install, closed }
}

/** Above the tabs, until it is refused; then only in the profile. */
export function InstallBanner() {
  const { install, closed } = useInstall()
  if (!install || closed) return null
  return html`<section class="install" aria-label="Installazione"><img src="/icons/icon-192.png" alt="" /><p>Usa Palestra come app</p>
    <button class="link" onClick=${install}>Installa</button>
    <button class="square" aria-label="Non ora" onClick=${close}><${Icon} name="x" /></button></section>`
}
