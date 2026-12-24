import { html, Icon, goal, isBodyweight, num, turnsOf } from './ui.js'
import { Grip } from './drag.js'

// The attempt board: exercises in rows, sets in numbered columns. Before, during and after a workout.

const MOST = 5
/** counts: how many sets every exercise has. */
export const columnsFor = (counts) => Math.min(MOST, Math.max(3, ...counts))

export const Head = ({ columns }) => html`<thead><tr><th scope="col">Esercizio</th>${Array.from({ length: columns }, (_, n) => html`<th scope="col" key=${n}><span class="sr">Serie </span>${n + 1}</th>`)}</tr></thead>`

/** The rows of an exercise: more sets than columns continue on the next line, under the same numbers. name: what is in the first cell. */
export function Lines({ columns, cells, name, class: kind }) {
  const lines = Array.from({ length: Math.max(1, Math.ceil(cells.length / columns)) }, (_, n) => cells.slice(n * columns, (n + 1) * columns))
  return lines.map((line, n) => html`<tr key=${n} class=${kind}>
    ${n === 0 && html`<th scope="row" rowspan=${lines.length}>${name}</th>`}
    ${line}${Array.from({ length: columns - line.length }, (_, k) => html`<td key=${`empty-${k}`}></td>`)}</tr>`)
}

/**
 * The exercises of a workout that can still be put in order, the ones done in turn together. row(item, bars): the rows of one, with in its
 * first cell the bars that move it, if there is where to; onMove(key, to): see moveTurn in shared.js.
 */
export function Turns({ items, row, onMove }) {
  const turns = turnsOf(items)
  const move = (at, to) => { if (to !== at && turns[to]) onMove(turns[at][0].key, to) }
  return turns.map((turn, at) => {
    const bars = turns.length > 1 && html`<${Grip} label=${turn.map((i) => i.label).join(' e ')} onPlace=${(_, to) => move(at, to)}
      onStep=${(by, bar) => { move(at, at + by); requestAnimationFrame(() => bar.focus()) }} />`
    return html`<tbody key=${turn[0].key} data-row>${turn.map((item, n) => row(item, n === 0 && bars))}</tbody>`
  })
}

export const short = (item, set, n) => set.reps < (goal(item, n)?.min ?? 0)

/** A set that was done; a tap opens it again. n: its place, from 0. */
export function DoneSet({ item, set, n, state = '', onOpen }) {
  const free = isBodyweight(item, set.weight)
  const missed = short(item, set, n)
  const said = `Serie ${n + 1}: ${free ? '' : `${num(set.weight)} kg per `}${set.reps} ${item.timed ? 'secondi' : 'ripetizioni'}${missed ? ', sotto le previste' : ''}. ${set.refused ? 'Non accettata, correggi' : 'Correggi'}`
  return html`<td class=${`done ${missed ? 'miss' : ''} ${state}`}>
    <button aria-label=${said} onClick=${onOpen}>${set.refused ? html`<${Icon} name="warning" />` : html`<b>${num(free ? set.reps : set.weight)}</b>`}<small>${free ? (item.timed ? 's' : 'rip.') : `×${set.reps}`}</small></button></td>`
}
