/** About the reading of the photos: seconds for each one, and what to know while it goes on. */
export const reading = { seconds: () => 10, hint: 'Prosegue anche uscendo dall’app. Fronte e retro vengono abbinati automaticamente.' }

/** The version of these pages, as in their address: /v/<version>/js/api.js */
export const version = new URL(import.meta.url).pathname.split('/')[2]
/** The one there is now, as far as this page knows. state: the last answer of the server. */
export const newest = (state) => state?.version

// --- What is in the way of the server ------------------------------------------------
// null, 'offline', 'server' when that does not answer, or 'login' when the one with Google has expired.
let trouble = globalThis.navigator?.onLine === false ? 'offline' : null
const watchers = new Set()
function met(what) {
  if (what === trouble) return
  trouble = what
  watchers.forEach((w) => w(what))
}
globalThis.addEventListener?.('offline', () => met('offline'))
export const connection = { now: () => trouble, watch: (fn) => { watchers.add(fn); return () => watchers.delete(fn) } }

/** Calls fn when somebody is back on this page, or the network is: meanwhile another device can have changed the data. Returns how to stop. */
export function onReturn(fn) {
  let last = 0
  const back = () => {
    // Coming back is two events, one after the other.
    if (document.visibilityState !== 'visible' || Date.now() - last < 1000) return
    last = Date.now()
    fn()
  }
  document.addEventListener('visibilitychange', back)
  addEventListener('focus', back)
  addEventListener('online', fn)
  return () => {
    document.removeEventListener('visibilitychange', back)
    removeEventListener('focus', back)
    removeEventListener('online', fn)
  }
}

// --- What the server said the last time, for when it cannot be asked --------------------
const COPIES = 'dati'
const KEPT = /^(state|strengths|plans|workouts)\b|^exercises\/\d+\/history$/
async function keep(path, text) {
  try { await (await caches.open(COPIES)).put(`/api/${path}`, new Response(text)) } catch { /* a private window, or a full one: it needs the network */ }
}
/** The last answer to a question, null when there is none. */
export async function kept(path) {
  try { return JSON.parse(await (await (await caches.open(COPIES)).match(`/api/${path}`)).text()) } catch { return null }
}
/** Asks something now, to have it when there is no network. */
export const atHand = (path) => { api('GET', path).catch(() => {}) }
/** Nothing of the owner stays on this device. */
export const forget = () => caches.delete(COPIES)

/**
 * Calls the server. Throws an Error whose message can be shown as it is; `waits`: it did not get there, and can be tried again as it is.
 * Without a network what was already seen answers as the last time, but for who wants it fresh or not at all.
 */
export async function api(method, path, body, { fresh, ...options } = {}) {
  const headers = { 'X-Palestra': '1' }
  const isFile = body instanceof Blob
  if (body !== undefined && !isFile) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(body)
  }
  const isKept = method === 'GET' && KEPT.test(path)
  let res, text
  try {
    // With little signal an answer may never come. Only a photo can take long.
    res = await fetch(`/api/${path}`, { method, headers, body, redirect: 'manual', signal: isFile ? undefined : AbortSignal.timeout(isKept ? 8_000 : 20_000), ...options })
    text = await res.text()
  } catch { /* said below */ }
  // Once the login has expired the proxy redirects to it.
  const problem = !res || text === undefined ? 'offline' : res.type === 'opaqueredirect' || res.status === 401 ? 'login' : res.status > 501 ? 'server' : null
  met(problem)
  if (problem) {
    const old = isKept && !fresh && await kept(path)
    if (old) return old
    throw Object.assign(new Error({ offline: 'Connessione assente.', server: 'Server non raggiungibile.', login: 'Accesso scaduto.' }[problem]), { waits: true })
  }
  let data = null
  try { data = JSON.parse(text) } catch { /* not one of our answers */ }
  if (!res.ok || !data) throw Object.assign(new Error(data?.error || 'Errore del server. Riprova.'), { status: res.status })
  if (isKept) keep(path, text)
  return data
}
