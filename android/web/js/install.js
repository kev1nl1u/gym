import { html, useState, Icon } from './ui.js'
import { opened } from './api.js'
import { android } from './native.js'
import { newVersion, useStatus } from './account.js'

// In place of public/js/install.js: here what can be installed is a new version of the app itself.

/** The page works with the data it found: if this is a new version, from now on it is the good one (see Pages.java). */
export async function setUp() {
  await opened
  setTimeout(() => { if (document.querySelector('nav.tabs') && document.querySelector('main')) android.ready() }, 400)
}

let refused = false

/** Above the tabs, once there is a new version that the pages alone cannot bring. */
export function InstallBanner() {
  const { update, size } = useStatus()
  const [closed, setClosed] = useState(refused)
  if (update !== 'app' || closed) return null
  return html`<section class="install" aria-label="Aggiornamento"><img src="/icons/icon-192.png" alt="" /><p>${newVersion(size)}</p>
    <button class="link" onClick=${() => android.getUpdate()}>Scarica</button>
    <button class="square" aria-label="Non ora" onClick=${() => { refused = true; setClosed(true) }}><${Icon} name="x" /></button></section>`
}
