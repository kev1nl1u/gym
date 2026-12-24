import { html, useEffect, useRef, useState, num, day, plural } from './ui.js'

const HEIGHT = 184
const PAD = { top: 12, right: 12, bottom: 24, left: 38 }

/** Three to five round values covering the data. */
function ticks(min, max) {
  const span = max - min || 1
  const raw = span / 3
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw)
  const from = Math.max(0, Math.floor(min / step) * step)
  const list = [from]
  while (list.at(-1) < max) list.push(Math.round((list.at(-1) + step) * 1000) / 1000)
  return list
}

const NONE = []

/**
 * One line over time. measures: [{ date, value, note }], oldest first. guess: the same for what comes after them and is only
 * estimated, up to today: dashed, with its number in yellow. pauses: [{ startedOn, endedOn }], where the line stops, over a band.
 * The values are also listed in the table that follows every chart.
 */
export function LineChart({ measures, guess = NONE, pauses = NONE, unit, label }) {
  const points = [...measures, ...guess]
  const box = useRef(null)
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState(null)
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [])
  useEffect(() => setActive(null), [measures, guess])

  const times = points.map((p) => +new Date(p.date))
  const values = points.map((p) => p.value)
  const [low, high] = [Math.min(...values), Math.max(...values)]
  // At least a twentieth of the value from the bottom to the top: one kg more on seventy is no mountain.
  const spare = Math.max(0, 0.05 * high - (high - low)) / 2
  const levels = ticks(low - spare, high + spare)
  const [t0, t1] = [times[0], times.at(-1)]
  const x = (t) => (t1 === t0 ? (PAD.left + width - PAD.right) / 2 : PAD.left + ((t - t0) / (t1 - t0)) * (width - PAD.left - PAD.right))
  const y = (v) => HEIGHT - PAD.bottom - ((v - levels[0]) / (levels.at(-1) - levels[0])) * (HEIGHT - PAD.top - PAD.bottom)
  const last = points.length - 1
  const shown = active ?? last
  const estimated = (i) => i >= measures.length
  const path = (list, from = 0) => list.map((p, i) => `${x(times[from + i])},${y(p.value)}`).join(' ')
  const stops = pauses.map((p) => [+new Date(p.startedOn), +new Date(p.endedOn)]).filter(([from, to]) => to > t0 && from < t1)
  // The measures between one pause and the next: [index of the first, how many].
  const runs = []
  measures.forEach((_, i) => (i && !stops.some(([, to]) => times[i - 1] < to && times[i] >= to) ? runs.at(-1)[1]++ : runs.push([i, 1])))

  function point(e) {
    const at = e.clientX - box.current.getBoundingClientRect().left
    setActive(times.reduce((best, t, i) => (Math.abs(x(t) - at) < Math.abs(x(times[best]) - at) ? i : best), 0))
  }
  function key(e) {
    const to = { ArrowLeft: Math.max(0, shown - 1), ArrowRight: Math.min(last, shown + 1), Home: 0, End: last }[e.key]
    if (to === undefined) return
    e.preventDefault()
    setActive(to)
  }

  return html`<figure class="chart">
    <figcaption><b class=${estimated(shown) ? 'unsure' : ''}>${num(points[shown].value)} <small>${unit}</small></b><span>${estimated(shown) ? shown === last ? 'stima di oggi' : `${day(points[shown].date)}, stima` : `${day(points[shown].date)}${points[shown].note ? `, ${points[shown].note}` : ''}`}</span></figcaption>
    <div ref=${box} class="plot" tabindex="0" role="img" aria-label=${`${label}: da ${num(values[0])} a ${num(values[last])} ${unit}, ${plural(measures.length, 'misura', 'misure')}${guess.length ? ' e la stima di oggi' : ''}. Usa le frecce per scorrerle.`}
      onPointerMove=${point} onPointerDown=${point} onPointerLeave=${(e) => e.pointerType === 'mouse' && setActive(null)} onKeyDown=${key} onBlur=${() => setActive(null)}>
      ${width > 0 && html`<svg width=${width} height=${HEIGHT} aria-hidden="true">
        ${stops.map(([from, to]) => { const [left, right] = [x(Math.max(from, t0)), x(Math.min(to, t1))]; return html`<g key=${from} class="stop"><rect x=${left} y=${PAD.top} width=${Math.max(2, right - left)} height=${HEIGHT - PAD.top - PAD.bottom} />
          ${right - left > 44 && html`<text x=${(left + right) / 2} y=${PAD.top + 16} text-anchor="middle">pausa</text>`}</g>` })}
        ${levels.map((v) => html`<g key=${v}><line class="grid" x1=${PAD.left} x2=${width - PAD.right} y1=${y(v)} y2=${y(v)} /><text x=${PAD.left - 8} y=${y(v) + 5} text-anchor="end">${num(v)}</text></g>`)}
        ${points.length > 1 && html`<text x=${PAD.left} y=${HEIGHT - 6}>${day(points[0].date)}</text>`}
        <text x=${points.length > 1 ? width - PAD.right : x(t0)} y=${HEIGHT - 6} text-anchor=${points.length > 1 ? 'end' : 'middle'}>${day(points[last].date)}</text>
        ${active !== null && html`<line class="cross" x1=${x(times[active])} x2=${x(times[active])} y1=${PAD.top} y2=${HEIGHT - PAD.bottom} />`}
        ${runs.map(([from, n]) => html`<polyline key=${from} points=${path(measures.slice(from, from + n), from)} />`)}
        ${guess.length > 0 && html`<polyline class="guess" points=${path([...measures.slice(-1), ...guess], Math.max(0, measures.length - 1))} />`}
        ${measures.map((p, i) => (measures.length <= 12 || runs.some(([from, n]) => from === i && n === 1)) && html`<circle key=${i} cx=${x(times[i])} cy=${y(p.value)} r="3" />`)}
        <circle class=${`mark ${estimated(shown) ? 'guess' : ''}`} cx=${x(times[shown])} cy=${y(points[shown].value)} r="5" />
      </svg>`}
    </div>
  </figure>`
}
