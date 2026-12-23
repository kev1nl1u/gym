// Moving an exercise of the sheet by its three bars, also from a day to another.

const EDGE = 70 // px from the top or the bottom where the list scrolls by itself

/**
 * Follows the finger from the press on the bars. While it moves the rows are shown short, one line each, and a line marks
 * where the exercise would go. onPlace(day, at): the key of the day, and the place in it counted without the exercise.
 */
export function dragRow(e, onPlace) {
  if (e.button || !e.isPrimary) return
  e.preventDefault()
  const { pointerId, clientY: from } = e
  const row = e.currentTarget.closest('li')
  const scroll = row.closest('.scroll')
  const grab = from - row.getBoundingClientRect().top
  let y = from
  let shift = 0
  let frame = null
  let target = null
  let marked = null

  function begin() {
    document.activeElement?.blur()
    scroll.classList.add('sorting')
    row.classList.add('lifted')
    // The rows above got shorter: this one stays under the finger.
    scroll.scrollTop += row.getBoundingClientRect().top - (y - grab)
    follow()
  }
  function follow() {
    const view = scroll.getBoundingClientRect()
    const near = y < view.top + EDGE ? y - view.top - EDGE : y > view.bottom - EDGE ? y - view.bottom + EDGE : 0
    if (near) scroll.scrollTop += Math.max(-EDGE, Math.min(EDGE, near)) / 6
    const { top, height } = row.getBoundingClientRect()
    shift += Math.max(view.top, Math.min(view.bottom - height, y - grab)) - top
    row.style.transform = `translateY(${shift}px)`
    mark()
    frame = requestAnimationFrame(follow)
  }
  function mark() {
    const days = [...scroll.querySelectorAll('[data-day]')]
    const day = days.findLast((d) => d.getBoundingClientRect().top <= y) ?? days[0]
    const others = [...day.querySelectorAll('.items > li')].filter((li) => li !== row)
    const middle = (li) => { const { top, height } = li.getBoundingClientRect(); return top + height / 2 }
    const at = others.filter((li) => middle(li) < y).length
    target = { day: Number(day.dataset.day), at }
    const [place, where] = others[at] ? [others[at], 'before'] : others.length ? [others.at(-1), 'after'] : [day.querySelector('.items'), 'before']
    if (marked && marked !== place) delete marked.dataset.drop
    place.dataset.drop = where
    marked = place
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
    if (marked) delete marked.dataset.drop
    scroll.classList.remove('sorting')
    row.classList.remove('lifted')
    row.style.transform = ''
    if (event.type === 'pointerup' && target) onPlace(target.day, target.at)
    else row.scrollIntoView({ block: 'center' })
  }
  const listeners = [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', end]]
  for (const [name, on] of listeners) addEventListener(name, on)
}
