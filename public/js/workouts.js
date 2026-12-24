import { useEffect, useState } from '../vendor/preact.js'
import { api } from './api.js'
import { FREE } from './shared.js'

// The workout going on, and the ones still to be sent. What is done stays on this device first and is sent right after: a gym without
// network changes nothing, it goes when it can and in the order it was done. In the app for Android it goes in the database of the phone.
//
// A workout is as the server gives it (workout() in server/store.js); here it also has:
//   known      whether the server has it          rev, sent   how many times it was changed here, and how many of them were sent
//   removed    codes of the sets taken away       moved       its exercises are to be sent: in another order, or more than on the sheet
//   sets       sent, or refused: why the server did not take one               error       why the server did not take the workout

const KEY = 'workouts'
const FORGOTTEN = 6 * 3_600_000 // without a set for so long, it is over and nobody said so
const AGAIN = 15_000 // at most, from one try to the next

const lastTime = (w) => w.sets.reduce((last, s) => (s.at > last ? s.at : last), w.startedAt)
const isDue = (w) => w.rev !== w.sent
/** One that the server has, as it is kept here. */
const taken = (w) => ({ ...w, known: true, rev: 0, sent: 0, removed: [], moved: false, error: null, sets: w.sets.map((s) => ({ ...s, sent: true, refused: null })) })

/** What the server has to know of an exercise to put it in its place; free: it is not on the sheet, and nobody else can say how it is wanted. */
const placed = ({ exerciseId, label, free, sets, repsMax, timed }) => ({ exerciseId, label, ...(free && { added: true, sets, reps: repsMax, timed }) })

/** storage: like localStorage; post(changes) and get(code): the server. */
export function createWorkouts({ storage, post, get }) {
  let list = []
  const watchers = new Set()
  const ended = new Set() // codes of the ones that are over, for who still believes the contrary
  const read = () => { try { list = JSON.parse(storage.getItem(KEY)) ?? [] } catch { list = [] } }
  read()
  function set(next) {
    list = next
    try { list.length ? storage.setItem(KEY, JSON.stringify(list)) : storage.removeItem(KEY) } catch { /* no room left: it goes on from memory */ }
    watchers.forEach((w) => w())
  }
  const find = (uid) => list.find((w) => w.uid === uid) ?? null
  const put = (w) => set(find(w.uid) ? list.map((x) => (x.uid === w.uid ? w : x)) : [...list, w])
  function remove(uid) {
    ended.add(uid)
    set(list.filter((w) => w.uid !== uid))
  }

  /** Changes a workout and sends it. One that is over, and sent already, comes back here until the change is sent too. */
  function change(workout, how) {
    const now = find(workout.uid) ?? taken(workout)
    const next = { ...now, ...how(now), rev: now.rev + 1, error: null }
    put(next)
    flush()
    return next
  }

  function finish(workout) {
    const now = find(workout.uid) ?? workout
    ended.add(now.uid)
    // Opened by mistake, and nobody else knows.
    if (!now.sets.length && !now.known) return remove(now.uid)
    change(now, (w) => ({ finishedAt: lastTime(w) }))
  }

  // --- Sending ---
  let busy = null
  let timer = null
  let failed = 0 // tries, one after the other
  /** Sends what is still only here, the oldest first. Ends when nothing is left, or nothing gets through: then it goes on by itself later. */
  const flush = () => (busy ??= deliver())
  async function deliver() {
    clearTimeout(timer)
    await null // what is changed by the same tap goes together
    for (;;) {
      const w = list.find((x) => isDue(x) && !x.error)
      // In the same breath, so that whatever is changed from here on is sent by another round.
      if (!w) { busy = null; return }
      try {
        const { uid, known, startedAt, days, removed } = w
        delivered(w, await post({
          uid, known, startedAt, days, removed, finished: Boolean(w.finishedAt), sets: w.sets.filter((s) => !s.sent && !s.refused), ...(w.moved && { items: w.items.map(placed) }),
        }))
        failed = 0
      } catch (err) {
        if (err.waits) {
          timer = setTimeout(flush, Math.min(AGAIN, 1000 * 2 ** failed++))
          busy = null
          return
        }
        const now = find(w.uid)
        if (!now) continue
        if (err.status !== 404) put({ ...now, error: err.message })
        // Deleted from another device. What was done since then is not lost: it makes a workout of its own.
        else if (now.sets.some((s) => !s.sent)) put({ ...now, known: false, moved: true, sets: now.sets.map((s) => ({ ...s, sent: false })) })
        else remove(w.uid)
      }
    }
  }
  /** w: the workout as it was sent. It can have been changed since then, and those changes are still to go. */
  function delivered(w, { over, refused }) {
    const now = find(w.uid)
    if (!now) return
    const same = (s) => w.sets.some((x) => x.uid === s.uid && x.weight === s.weight && x.reps === s.reps)
    const sets = now.sets.map((s) => (!same(s) || s.refused ? s : refused[s.uid] ? { ...s, refused: refused[s.uid] } : { ...s, sent: true }))
    // Over also when it was ended on another device. A set that was not taken stays here until it is put right.
    const finishedAt = now.finishedAt ?? (over ? lastTime(now) : null)
    if (finishedAt && now.rev === w.rev && !sets.some((s) => s.refused)) return remove(w.uid)
    put({ ...now, finishedAt, known: true, sent: w.rev, removed: now.removed.filter((uid) => !w.removed.includes(uid)), moved: now.moved && now.items !== w.items, sets })
  }

  return {
    list: () => list,
    watch: (fn) => { watchers.add(fn); return () => watchers.delete(fn) },
    find,
    flush,
    isOver: (uid) => ended.has(uid),

    /** day: one of the sheet in use, with its exercises; none for a workout without a sheet. items: the same in another order, or with more of them. */
    begin(day = null, items = day?.items ?? []) {
      put({
        uid: crypto.randomUUID(), name: day?.name ?? FREE, startedAt: new Date().toISOString(), finishedAt: null, days: day ? [day.id] : [], items, sets: [],
        known: false, rev: 1, sent: 0, removed: [], moved: Boolean(day) && items !== day.items, error: null,
      })
      flush()
    },
    /** One started on another device. */
    take(workout) {
      if (workout.finishedAt) ended.add(workout.uid)
      else put(taken(workout))
    },
    /** at: when they were done, if not now. */
    add: (workout, sets, at = new Date().toISOString()) => change(workout, (w) => ({ sets: [...w.sets, ...sets.map((s) => ({ ...s, uid: crypto.randomUUID(), at, sent: false, refused: null }))] })),
    correct: (workout, uid, values) => change(workout, (w) => ({ sets: w.sets.map((s) => (s.uid === uid ? { ...s, ...values, sent: false, refused: null } : s)) })),
    drop: (workout, uid) => change(workout, (w) => ({ sets: w.sets.filter((s) => s.uid !== uid), removed: [...w.removed, uid] })),
    /** Another day of the sheet, like the abs. */
    join: (workout, day) => change(workout, (w) => ({
      name: w.name === FREE ? day.name : `${w.name} + ${day.name}`, days: [...w.days, day.id], items: [...w.items, ...day.items.filter((i) => !w.items.some((x) => x.key === i.key))],
    })),
    /** Its exercises in another order, one more or one less. */
    arrange: (workout, items) => change(workout, () => ({ items, moved: true })),
    finish,
    /** Deleted: there is nothing left to send. */
    forget: remove,
    retry() {
      set(list.map((w) => ({ ...w, error: null })))
      return flush()
    },

    /**
     * When the app is opened, or looked at again. A workout left open is over since its last set; the one going on takes what was done
     * to it on another device, and what has changed on its sheet.
     */
    async wake() {
      for (const w of list.filter((x) => !x.finishedAt && Date.now() - Date.parse(lastTime(x)) > FORGOTTEN)) finish(w)
      await flush()
      const w = list.find((x) => !x.finishedAt)
      if (!w || isDue(w)) return
      let found = null
      try { found = await get(w.uid) } catch (err) { if (err.status !== 404) return }
      // Changed here in the meantime: the next time.
      if (find(w.uid)?.rev !== w.rev) return
      if (!found || found.finishedAt) return remove(w.uid)
      const now = taken(found)
      put({ ...now, rev: w.rev, sent: w.rev, sets: [...now.sets, ...w.sets.filter((s) => s.refused)] })
    },
    /** Changed by another window of the same browser. */
    reread() {
      read()
      watchers.forEach((w) => w())
    },
  }
}

export const workouts = createWorkouts({
  storage: globalThis.localStorage,
  // keepalive: it goes through also when the phone is locked right after the tap.
  post: (changes) => api('POST', 'workouts', changes, { keepalive: true, signal: AbortSignal.timeout(10_000) }),
  get: (uid) => api('GET', `workouts/${uid}`, undefined, { fresh: true }),
})
globalThis.addEventListener?.('storage', (e) => { if (e.key === KEY) workouts.reread() })

/** The workouts on this device, again at every change. */
export function useWorkouts() {
  const [list, setList] = useState(workouts.list)
  useEffect(() => {
    setList(workouts.list())
    return workouts.watch(() => setList(workouts.list()))
  }, [])
  return list
}
