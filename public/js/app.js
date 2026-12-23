import { html, render, useCallback, useEffect, useRef, useState, api, Icon, ErrorNote, Loading, Top } from './ui.js'
import { Training } from './training.js'
import { Plans } from './plans.js'
import { Progress } from './progress.js'
import { Profile } from './profile.js'
import { InstallBanner } from './install.js'

const TABS = [
  ['', 'Allenamento', 'barbell', Training],
  ['schede', 'Schede', 'clipboard-text', Plans],
  ['progressi', 'Progressi', 'chart-line-up', Progress],
  ['profilo', 'Profilo', 'user', Profile],
]
const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)

function App() {
  const [path, setPath] = useState(read)
  const [state, setState] = useState(null)
  const [error, setError] = useState(null)
  const page = useRef(null) // version of the app this page belongs to
  const refresh = useCallback(async () => {
    const next = await api('GET', 'state')
    page.current ??= next.version
    setState(next)
  }, [])
  const latest = useRef(null)
  latest.current = state?.version
  const load = () => { setError(null); refresh().catch((err) => setError(err.message)) }

  useEffect(() => {
    load()
    const change = () => {
      // Updated on the server since this page was opened: the next screen comes from the new one.
      if (latest.current && latest.current !== page.current) return location.reload()
      setPath(read())
    }
    addEventListener('hashchange', change)
    change() // it can have changed before this was listening
    return () => removeEventListener('hashchange', change)
  }, [])

  const [slug = '', ...rest] = path
  const [, title, , Screen] = TABS.find(([s]) => s === slug) ?? TABS[0]
  useEffect(() => { document.title = `${title} | Palestra` }, [title])

  return html`
    ${state
      ? html`<${Screen} key=${slug} path=${rest} state=${state} setState=${setState} refresh=${refresh} />`
      : html`<main class="page"><${Top} title=${title} /><${ErrorNote} retry=${load}>${error}<//>${!error && html`<${Loading} />`}</main>`}
    ${state && !rest.length && !(state.open && Screen === Training) && html`<${InstallBanner} />`}
    <nav class="tabs" aria-label="Principale">${TABS.map(([s, name, icon]) => html`
      <a key=${s} href=${`#/${s}`} aria-current=${s === slug ? 'page' : undefined}><${Icon} name=${s === slug ? `${icon}-fill` : icon} />${name}</a>`)}</nav>`
}

render(html`<${App} />`, document.getElementById('app'))
navigator.serviceWorker?.register('/sw.js')
