import { html, useState, api, Choice, Dialog, ErrorNote, Stepper, counted, useAction, weightFor } from './ui.js'
import { kept } from './api.js'
import { ExerciseSearch } from './exercises.js'

// An exercise added to a workout: which one, for how many sets of how many repetitions, with which weight. The sheet stays as it is.

/**
 * The exercise as a workout needs it, with the weight to use. work: { sets, reps, timed }; uid: of the workout, once it has begun.
 * Where nobody can be asked the weight comes from the strengths known the last time, or there is none.
 */
export async function addition(exercise, label, { sets, reps, timed }, uid) {
  const query = new URLSearchParams({ label, sets, reps, ...(timed && { timed: 1 }), ...(uid && { workout: uid }) })
  try {
    return await api('GET', `exercises/${exercise.id}/suggestion?${query}`, undefined, { signal: AbortSignal.timeout(5000) })
  } catch (err) {
    if (!err.waits) throw err
    const known = (await kept('strengths'))?.find((s) => s.id === exercise.id)
    return {
      key: `${exercise.id}|${label}`, exerciseId: exercise.id, label, name: exercise.name, equipment: exercise.equipment, free: true, sets, repsMin: reps, repsMax: reps, timed,
      scheme: null, finish: null, hold: null, rest: null, weights: [], linked: false, notes: '', perSide: Boolean(known?.perSide), step: known?.step ?? null, last: null, followed: false,
      suggestion: { weights: known && !timed ? [weightFor(known, exercise.equipment, sets, reps)] : [], reason: known && !known.last ? 'Prima volta: stima prudente.' : '' },
    }
  }
}

/** What to start from: usual, how it was asked the last time, as far as it was said. */
export const startOf = (usual) => ({ sets: usual?.sets ?? 3, reps: usual?.reps ?? 10, timed: Boolean(usual?.timed) })

/** The exercise of a workout that one stands for, also when it is there under another name. */
export const among = (items, { exercise, label }) => items.find((i) => i.exerciseId === exercise.id && i.label === label) ?? items.find((i) => i.exerciseId === exercise.id)

/** Sets and repetitions, or seconds, of an exercise. start: { sets, reps, timed }; children: what else is asked; buttons(work): what to do with them. */
export function Work({ label, name, equipment, start, children, buttons, onClose }) {
  const [work, setWork] = useState(start)
  const { sets, reps, timed } = work
  const { by, ...what } = counted(timed)
  return html`<${Dialog} title=${label} onClose=${onClose}>
    ${name !== label && html`<p class="standard">${name}</p>`}
    ${(equipment === 'corpo' || start.timed) && html`<${Choice} label="Obiettivo" name="timed" value=${timed} options=${[[false, 'Ripetizioni'], [true, 'Secondi']]} onChange=${(on) => setWork({ sets, reps: on ? 30 : 10, timed: on })} />`}
    <div class="pair">
      <${Stepper} label="Serie" names=${['Togli una serie', 'Aggiungi una serie']} whole maxlength="2" least=${1} most=${20} value=${sets} onChange=${(n) => setWork({ ...work, sets: n })} />
      <${Stepper} ...${what} by=${[by, by]} whole maxlength="4" least=${1} most=${timed ? 3600 : 100} value=${reps} onChange=${(n) => setWork({ ...work, reps: n })} /></div>
    ${children}
    ${buttons(work, sets > 0 && reps > 0)}
  <//>`
}

/**
 * Looks one up, then asks how much of it. items: the exercises of the workout; uid: see addition(); onFound(item): it is one of them already.
 * ways: [[what a button says, what it does with the new exercise], ...], the last one is the main one.
 */
export function AddExercise({ state, refresh, items, uid, ways, onFound, onClose }) {
  const [found, setFound] = useState(null)
  const { busy, error, run } = useAction()
  if (!found) {
    return html`<${ExerciseSearch} title="Aggiungi esercizio" state=${state} refresh=${refresh} onClose=${onClose}
      onPick=${(one) => { const there = among(items, one); there ? onFound(there) : setFound(one) }} />`
  }
  const { exercise, label } = found
  return html`<${Work} label=${label} name=${exercise.name} equipment=${exercise.equipment} start=${startOf(exercise.usual)} onClose=${onClose} buttons=${(work, ready) => html`<${ErrorNote}>${error}<//>
    <div class=${ways.length > 1 ? 'pair' : 'stack'}>${ways.map(([text, go], n) => html`<button key=${text} class=${`btn ${n === ways.length - 1 ? 'act' : ''}`} disabled=${busy || !ready}
      onClick=${() => run(async () => go(await addition(exercise, label, work, uid)))}>${text}</button>`)}</div>`} />`
}

/** Changes how much of an added one is to be done. onRemove: null once some of it was done. */
export function ChangeExercise({ item, uid, onSave, onRemove, onClose }) {
  const { busy, error, run } = useAction()
  const { exerciseId: id, label, name, equipment, sets, repsMax: reps, timed } = item
  return html`<${Work} label=${label} name=${name} equipment=${equipment} start=${startOf({ sets, reps, timed })} onClose=${onClose} buttons=${(work, ready) => html`<${ErrorNote}>${error}<//>
    <div class=${onRemove ? 'pair' : 'stack'}>${onRemove && html`<button class="btn danger" disabled=${busy} onClick=${onRemove}>Togli</button>`}
      <button class="btn act" disabled=${busy || !ready} onClick=${() => run(async () => onSave(await addition({ id, name, equipment }, label, work, uid)))}>Salva</button></div>`} />`
}
