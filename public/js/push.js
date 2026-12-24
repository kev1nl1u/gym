import { api } from './api.js'

// The end of the rest said by the server when the page is not in sight, also to a phone that is asleep: see server/push.js.

const OFF = 'rest-silent' // turned off on this device
const TAG = 'recupero' // the same as in sw.js

const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export const BLOCKED = 'Notifiche bloccate: consentile per questo sito nelle impostazioni del browser.'

/** 'on', 'off', 'blocked' in the settings of the browser, or 'missing' where there are no notifications. */
export function pushState() {
  if (!able()) return 'missing'
  if (Notification.permission === 'denied') return 'blocked'
  return Notification.permission === 'granted' && !localStorage.getItem(OFF) ? 'on' : 'off'
}

/** The address of this browser at its push service, made the first time. */
async function subscribe() {
  const { pushManager } = await navigator.serviceWorker.ready
  const { key } = await api('GET', 'rest')
  const own = Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
  const known = await pushManager.getSubscription()
  const same = known && new Uint8Array(known.options.applicationServerKey ?? []).join() === own.join()
  if (same) return known
  await known?.unsubscribe()
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: own })
}

let ready = null // the promise of the address
let wanted = null // the last thing asked for, while the one before is on its way
let busy = false

/**
 * Asks for a notification at the end of a rest, { until, next: what comes after }, or takes it back with null. The first
 * time the browser wants the permission, and shows its question only after a tap. When it fails the clock goes on alone.
 */
export async function remind(rest) {
  if (!able() || localStorage.getItem(OFF)) return
  wanted = { rest }
  if (busy) return
  busy = true
  try {
    while (wanted) {
      const { rest: now } = wanted
      wanted = null
      if (now && Notification.permission === 'default') await Notification.requestPermission()
      if (Notification.permission !== 'granted') continue
      const subscription = await (ready ??= subscribe())
      await api('PUT', 'rest', { subscription, ms: now ? Math.max(0, now.until - Date.now()) : null, text: now?.next }, { keepalive: true })
    }
  } catch {
    ready = null
  } finally {
    busy = false
  }
}

/** Takes away the ones already shown: whoever is looking at the page knows. */
export function clearReminders() {
  if (able()) navigator.serviceWorker.ready.then((r) => r.getNotifications({ tag: TAG })).then((list) => list.forEach((n) => n.close()), () => {})
}

/** Turns them on or off on this device. */
export async function choosePush(on) {
  if (on) {
    localStorage.removeItem(OFF)
    if (await Notification.requestPermission() === 'granted') await (ready ??= subscribe())
    return
  }
  await remind(null)
  localStorage.setItem(OFF, '1')
  ready = null
  await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe()
}
