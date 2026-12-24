import { html, render, useCallback, useEffect, useRef, useState, api, Icon, ErrorNote, Loading, Top } from './ui.js'
import { connection, kept, newest, onReturn, version } from './api.js'
import { Training } from './training.js'
import { Plans } from './plans.js'
import { Progress } from './progress.js'
import { Profile } from './profile.js'
import { InstallBanner, setUp } from './install.js'
import { Trouble } from './account.js'
import { useWorkouts, workouts } from './workouts.js'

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
  const asked = useRef(0)
  const refresh = useCallback(async () => {
    const turn = ++asked.current
    const next = await api('GET', 'state', undefined, { fresh: true })
    // Later than the answer to a newer question, it is old already.
    if (turn === asked.current) setState(next)
  }, [])
  const latest = useRef(null)
  latest.current = state
  const load = () => { setError(null); refresh().catch((err) => setError(err.message)) }

  useEffect(() => {
    // With little signal, or none, there is something to look at and to train with: what was known the last time.
    // It can be of a version before, that did not know of the pauses.
    kept('state').then((old) => old && setState((now) => now ?? { pauses: [], ...old }))
    load()
    const stop = onReturn(() => { workouts.wake().then(refresh).catch(() => {}) })
    const change = () => {
      // Updated since this page was opened: the next screen comes from the new one, if it can be reached. Asked once.
      const now = newest(latest.current)
      if (now && now !== version && !connection.now() && sessionStorage.getItem('version') !== now) {
        sessionStorage.setItem('version', now)
        return location.reload()
      }
      setPath(read())
    }
    addEventListener('hashchange', change)
    change() // it can have changed before this was listening
    return () => { stop(); removeEventListener('hashchange', change) }
  }, [])

  const [slug = '', ...rest] = path
  const [, title, , Screen] = TABS.find(([s]) => s === slug) ?? TABS[0]
  useEffect(() => { document.title = `${title} | Palestra` }, [title])
  const list = useWorkouts()
  // A workout says in its own dock what is in the way.
  const training = Screen === Training
  const going = list.some((w) => !w.finishedAt)
  // The next weights start from the last workout, as soon as the server has it.
  const over = list.filter((w) => w.finishedAt).length
  const before = useRef(over)
  useEffect(() => {
    if (over < before.current) refresh().catch(() => {})
    before.current = over
  }, [over])

  return html`
    ${state
      ? html`<${Screen} key=${slug} path=${rest} state=${state} setState=${setState} refresh=${refresh} />`
      : html`<main class="page"><${Top} title=${title} /><${ErrorNote} retry=${load}>${error}<//>${!error && html`<${Loading} />`}</main>`}
    ${!(training && going) && html`${state && !rest.length && html`<${InstallBanner} />`}<${Trouble} training=${training} />`}
    <nav class="tabs" aria-label="Principale">${TABS.map(([s, name, icon]) => html`
      <a key=${s} href=${`#/${s}`} aria-current=${s === slug ? 'page' : undefined}><${Icon} name=${s === slug ? `${icon}-fill` : icon} />${name}</a>`)}</nav>`
}

workouts.wake() // before anything is drawn: one left open yesterday is over
render(html`<${App} />`, document.getElementById('app'))
setUp()
