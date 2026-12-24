import { html, Icon } from './ui.js'

// Moving an exercise by its three bars: on a sheet, also from a day to another, and in a workout. What moves has data-row, the lists it
// can go to have data-rows.

const EDGE = 70 // px from the top or the bottom where the list scrolls by itself
const FLICK = 150 // ms: a shorter touch was meant to scroll, and met the bars by chance

/** The three bars. onPlace(list, at): the data-rows of the list, and the place in it counted without what moves; onStep(by): with the arrow keys. */
export const Grip = ({ label, onPlace, onStep }) => html`<button type="button" class="grip" aria-label=${`Sposta ${label}: trascina, o frecce su e giù`} onPointerDown=${(e) => dragRow(e, onPlace)}
  onKeyDown=${(e) => { const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (by) { e.preventDefault(); onStep(by, e.currentTarget) } }}><${Icon} name="list" /></button>`

/** What scrolls around a list: on a short screen it is the whole page. */
function scrollerOf(area) {
  for (let el = area; el; el = el.parentElement) if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el
  return area
}

/** Follows the finger from the press on the bars. While it moves the rows of a sheet are shown short, one line each, and the others make room for it. */
function dragRow(e, onPlace) {
  if (e.button || !e.isPrimary) return
  e.preventDefault()
  const { pointerId, clientY: from, timeStamp: since } = e
  const row = e.currentTarget.closest('[data-row]')
  const area = row.closest('.scroll')
  const scroll = scrollerOf(area)
  const grab = from - row.getBoundingClientRect().top
  let y = from
  let shift = 0
  let frame = null
  let blocks = [] // the other rows and the names of the lists, first to last, where they were before anything moved: { el, list, isRow, top, height }
  let was = 0 // how many of them were before the row
  let target = null

  function begin() {
    document.activeElement?.blur()
    navigator.vibrate?.(10)
    area.classList.add('sorting')
    row.classList.add('lifted')
    // The rows above got shorter: this one stays under the finger.
    scroll.scrollTop += row.getBoundingClientRect().top - (y - grab)
    const all = [...area.querySelectorAll('[data-rows]')].flatMap((list) => [...list.children].flatMap((el) => (el.matches('.items') ? [...el.children] : [el])).map((el) => {
      const isRow = 'row' in el.dataset
      // The name of a day can be stuck at the top: its place is the one of the day.
      return { el, list: list.dataset.rows, isRow, top: (isRow ? el : list).getBoundingClientRect().top + scroll.scrollTop, height: el.offsetHeight }
    })).filter((b) => b.height)
    was = all.findIndex((b) => b.el === row)
    blocks = all.toSpliced(was, 1)
    follow()
  }
  function follow() {
    const view = scroll.getBoundingClientRect()
    const edge = Math.min(EDGE, view.height / 4)
    const near = y < view.top + edge ? y - view.top - edge : y > view.bottom - edge ? y - view.bottom + edge : 0
    if (near) scroll.scrollTop += Math.max(-edge, Math.min(edge, near)) / 6
    const { top, height } = row.getBoundingClientRect()
    shift += Math.max(view.top, Math.min(view.bottom - height, y - grab)) - top
    row.style.transform = `translateY(${shift}px)`
    makeRoom(height)
    frame = requestAnimationFrame(follow)
  }
  /** Where it would go, with a gap there as high as the row. */
  function makeRoom(height) {
    const at = y + scroll.scrollTop
    // After the last row whose middle is above the finger, or after the name of a day.
    const to = Math.max(1, blocks.findLastIndex((b) => (b.isRow ? b.top + b.height / 2 : b.top) <= at) + 1)
    const { list } = blocks[to - 1]
    target = [list, blocks.slice(0, to).filter((b) => b.isRow && b.list === list).length]
    blocks.forEach(({ el }, n) => {
      const by = n >= was && n < to ? -height : n >= to && n < was ? height : 0
      el.style.transform = by ? `translateY(${by}px)` : ''
    })
  }
  function move(event) {
    if (event.pointerId !== pointerId) return
    y = event.clientY
    if (frame === null && Math.abs(y - from) > 4) begin()
  }
  function end(event) {
    if (event.type === 'keydown' ? event.key !== 'Escape' : event.pointerId !== pointerId) return
    for (const [name, on] of listeners) removeEventListener(name, on)
    if (frame === null) return
    cancelAnimationFrame(frame)
    area.classList.remove('sorting')
    row.classList.remove('lifted')
    for (const { style } of [row, ...blocks.map((b) => b.el)]) style.transform = ''
    if (event.type === 'pointerup' && event.timeStamp - since > FLICK) onPlace(...target)
    else row.scrollIntoView({ block: 'center' })
  }
  const listeners = [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', end]]
  for (const [name, on] of listeners) addEventListener(name, on)
}
