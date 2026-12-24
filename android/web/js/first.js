// Before everything else.

// New pages that break before they are ready are taken back at once: see Pages.java. A photo that is missing breaks nothing.
addEventListener('error', (e) => {
  if ((e.target === window && !/ResizeObserver/.test(e.message)) || e.target instanceof HTMLScriptElement) window.android?.broken(e.message ?? e.target.src)
}, true)

// What an older WebView lacks. The app asks for version 108 (MainActivity.java).

Map.groupBy ??= (list, key) => {
  const out = new Map()
  let n = 0
  for (const item of list) {
    const k = key(item, n++)
    if (out.has(k)) out.get(k).push(item)
    else out.set(k, [item])
  }
  return out
}
Array.prototype.toSpliced ??= function (...change) { // eslint-disable-line no-extend-native
  const out = [...this]
  out.splice(...change)
  return out
}
