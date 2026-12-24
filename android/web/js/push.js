import { android, once } from './native.js'

// In place of public/js/push.js: the end of the rest is an alarm of the phone (Rest.java), it needs no connection.

const OFF = 'rest-silent' // turned off by the owner
export const BLOCKED = 'Notifiche bloccate: consentile nelle impostazioni del telefono.'

/** 'on', 'off', or 'blocked' in the settings of the phone. */
export function pushState() {
  const allowed = android.notifications() // 'yes', 'no', 'ask' when it was never asked, 'again' after the first no
  if (allowed === 'no') return 'blocked'
  return allowed === 'yes' && !localStorage.getItem(OFF) ? 'on' : 'off'
}

async function ask(states) {
  if (!states.includes(android.notifications())) return
  const end = once('notifications')
  android.askNotifications()
  await end
}

let wanted = null // the last rest asked for: the one that counts, after the question of the phone
/** Asks for a notification at the end of a rest, { until, next: what comes after }, or takes it back with null. */
export async function remind(rest) {
  if (localStorage.getItem(OFF)) return
  wanted = rest
  if (rest) await ask(['ask'])
  if (wanted !== rest) return
  android.rest(rest ? Math.max(0, rest.until - Date.now()) : -1, rest?.next ?? '')
}

/** Takes away the one already shown: whoever is looking at the page knows. */
export const clearReminders = () => android.clearRest()

export async function choosePush(on) {
  if (on) {
    localStorage.removeItem(OFF)
    return ask(['ask', 'again'])
  }
  await remind(null)
  localStorage.setItem(OFF, '1')
}
