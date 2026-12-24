// The phone around the page: `android` is android/app/src/main/java/in/lkev/palestra/Bridge.java. Its methods answer at once, with a
// text; what takes longer ends with an event.

export const { android } = window

/** The Bridge these pages were written for: an older app does not take them. */
export const LEVEL = 2

const watchers = new Map() // event -> functions
/** Calls fn at every event of a kind; returns how to stop it. */
export function on(event, fn) {
  if (!watchers.has(event)) watchers.set(event, new Set())
  watchers.get(event).add(fn)
  return () => watchers.get(event).delete(fn)
}
/** The next event of a kind that passes the test. */
export const once = (event, test = () => true) => new Promise((done) => {
  const stop = on(event, (data) => { if (test(data)) { stop(); done(data) } })
})
window.fromAndroid = (event, data) => { for (const fn of [...watchers.get(event) ?? []]) fn(data) }

/** The answer of a method, or the error it met. */
export function answer(text) {
  const { error, ...rest } = JSON.parse(text)
  if (error) throw new Error(error)
  return rest
}

/** The back button of the phone: an open window closes first. Says whether there was one. */
window.goBack = () => {
  const open = [...document.querySelectorAll('dialog[open]')].at(-1)
  return Boolean(open) && !open.dispatchEvent(new Event('cancel', { cancelable: true }))
}

// The WebView cannot keep the screen on by itself: the app does (useWakeLock in public/js/ui.js).
Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { android.awake(true); return { release: () => android.awake(false) } } } })
